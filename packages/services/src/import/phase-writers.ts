import { and, asc, count, eq, inArray, isNull } from "@openstatus/db";
import {
  NEW_PAGE_CONFIGURATION_VALUE,
  maintenance,
  maintenanceUpdate,
  maintenancesToPageComponents,
  monitor,
  page,
  pageComponent,
  pageComponentGroup,
  pageSubscriber,
  pageSubscriberToPageComponent,
  statusReport,
  statusReportUpdate,
  statusReportUpdateToPageComponents,
  statusReportsToPageComponents,
  worstImpact,
} from "@openstatus/db/src/schema";
import type { PageComponentImpact } from "@openstatus/db/src/schema";
import type { PhaseResult, UpdateComponentImpact } from "@openstatus/importers";
import { uniqueRegions } from "@openstatus/utils";

import { emitAudit } from "../audit";
import {
  type DB,
  type ServiceContext,
  tryGetActorUserId,
  withTransaction,
} from "../context";
import { ConflictError } from "../errors";
import { assertCustomDomainAvailable } from "../page/internal";
import {
  withComponentImpacts,
  withPageComponentIds,
} from "../status-report/internal";
import type { ImportProviderName } from "./schemas";
import { clampPeriodicity, computePhaseStatus } from "./utils";

/**
 * Shared write-context threaded through every phase writer. Bundles the
 * service ctx (actor + workspace for audit attribution), the active
 * `tx`/db handle, and the provider name so per-resource audit rows carry
 * `source: "import"` + the source provider.
 */
export type PhaseContext = {
  ctx: ServiceContext;
  tx: DB;
  provider: ImportProviderName;
};

/**
 * Each phase writer mutates the phase in place:
 *   - sets per-resource `status` ("created" | "skipped" | "failed"),
 *   - stamps `openstatusId` on success,
 *   - records the per-resource `error` string on failure,
 *   - emits one audit row per *created* resource (skipped rows already
 *     have their original create audit; failed rows have nothing to
 *     attribute),
 *   - rolls the phase-level `status` up from its resources.
 *
 * Writers never throw on a single-resource failure — they only throw on
 * infrastructure errors (e.g. a required page record is missing). The
 * orchestrator in `run.ts` catches throws to abort the remaining phases.
 */

/**
 * Runs one resource's writes (row + children + links + audit) as a unit. A
 * half-written resource would otherwise match the idempotency check on the
 * next run and be skipped forever, never getting its missing children.
 * Reuses the caller's transaction when `pc.tx` already is one.
 */
// Scope is checked by `runImport`; `fn` emits the resource's audit rows.
// oxlint-disable-next-line openstatus/services-mutation-guards
function atomically<T>(
  pc: PhaseContext,
  fn: (tx: DB) => Promise<T>,
): Promise<T> {
  return withTransaction({ ...pc.ctx, db: pc.tx }, fn);
}

function earliestDate(dates: Date[]): Date | undefined {
  let min: Date | undefined;
  for (const d of dates) {
    if (!min || d.getTime() < min.getTime()) min = d;
  }
  return min;
}

function auditMeta(
  pc: PhaseContext,
  extra?: Record<string, unknown>,
): Record<string, unknown> {
  return { source: "import", provider: pc.provider, ...extra };
}

export async function writePagePhase(
  pc: PhaseContext,
  phase: PhaseResult,
  existingPageId?: number,
): Promise<number> {
  const { ctx, tx } = pc;
  const workspaceId = ctx.workspace.id;
  const limits = ctx.workspace.limits;

  const resource = phase.resources[0];
  if (!resource?.data) {
    throw new Error("No page data found in phase");
  }

  const data = resource.data as {
    workspaceId: number;
    title: string;
    description: string;
    slug: string;
    customDomain: string;
    published: boolean;
    icon: string;
  };

  // Strip the custom domain when the plan doesn't allow one — imports are
  // tolerant (skip/warn) rather than all-or-nothing.
  if (!limits["custom-domain"]) {
    data.customDomain = "";
  }

  if (existingPageId) {
    const existing = await tx
      .select()
      .from(page)
      .where(
        and(eq(page.id, existingPageId), eq(page.workspaceId, workspaceId)),
      )
      .get();

    if (!existing) {
      throw new Error(
        "Provided page not found or does not belong to workspace",
      );
    }

    resource.openstatusId = existingPageId;
    resource.status = "skipped";
    phase.status = computePhaseStatus(phase.resources);
    return existingPageId;
  }

  // Idempotency: slug is unique within a workspace.
  const existingBySlug = await tx
    .select()
    .from(page)
    .where(and(eq(page.slug, data.slug), eq(page.workspaceId, workspaceId)))
    .get();

  if (existingBySlug) {
    resource.openstatusId = existingBySlug.id;
    resource.status = "skipped";
    phase.status = computePhaseStatus(phase.resources);
    return existingBySlug.id;
  }

  // Same tolerance when another page already holds the domain. Checked only
  // on the insert path: a skipped existing page never writes the domain.
  if (data.customDomain) {
    try {
      await assertCustomDomainAvailable({
        tx,
        customDomain: data.customDomain,
      });
    } catch (err) {
      if (!(err instanceof ConflictError)) throw err;
      resource.error = `Custom domain ${data.customDomain} is already used by another status page; created without it.`;
      data.customDomain = "";
    }
  }

  const [inserted] = await tx
    .insert(page)
    .values({
      // `workspaceId` from ctx, not from provider-mapped `data`. Every
      // other phase writer (monitor / components / subscriber) already
      // uses the ctx-derived value; this keeps the authority consistent
      // and defends against the (unlikely) case where a provider mapper
      // round-trips the wrong workspace id into resource data.
      workspaceId,
      title: data.title,
      description: data.description,
      slug: data.slug,
      customDomain: data.customDomain,
      published: data.published,
      icon: data.icon,
      configuration: { value: NEW_PAGE_CONFIGURATION_VALUE },
    })
    .returning();

  if (!inserted) throw new Error("Failed to insert page");

  resource.openstatusId = inserted.id;
  resource.status = "created";
  phase.status = computePhaseStatus(phase.resources);

  await emitAudit(tx, ctx, {
    action: "page.create",
    entityType: "page",
    entityId: inserted.id,
    metadata: auditMeta(pc, { sourceId: resource.sourceId, slug: data.slug }),
    after: inserted,
  });

  return inserted.id;
}

export async function writeComponentGroupsPhase(
  pc: PhaseContext,
  phase: PhaseResult,
  pageId: number,
  groupIdMap: Map<string, number>,
): Promise<void> {
  const { ctx, tx } = pc;
  const workspaceId = ctx.workspace.id;

  for (const resource of phase.resources) {
    try {
      const data = resource.data as {
        workspaceId: number;
        pageId: number;
        name: string;
      };

      const existing = await tx
        .select()
        .from(pageComponentGroup)
        .where(
          and(
            eq(pageComponentGroup.name, data.name),
            eq(pageComponentGroup.pageId, pageId),
          ),
        )
        .get();

      if (existing) {
        groupIdMap.set(resource.sourceId, existing.id);
        resource.openstatusId = existing.id;
        resource.status = "skipped";
        continue;
      }

      const [inserted] = await tx
        .insert(pageComponentGroup)
        .values({ workspaceId, pageId, name: data.name })
        .returning();

      if (!inserted) {
        resource.status = "failed";
        resource.error = "Insert returned no result";
        continue;
      }

      groupIdMap.set(resource.sourceId, inserted.id);
      resource.openstatusId = inserted.id;
      resource.status = "created";

      await emitAudit(tx, ctx, {
        action: "page_component_group.create",
        entityType: "page_component_group",
        entityId: inserted.id,
        after: inserted,
        metadata: auditMeta(pc, {
          sourceId: resource.sourceId,
          pageId,
          name: data.name,
        }),
      });
    } catch (err) {
      resource.status = "failed";
      resource.error = err instanceof Error ? err.message : String(err);
    }
  }

  phase.status = computePhaseStatus(phase.resources);
}

export async function writeComponentsPhase(
  pc: PhaseContext,
  phase: PhaseResult,
  pageId: number,
  groupIdMap: Map<string, number>,
  componentIdMap: Map<string, number>,
  monitorIdMap?: Map<string, number>,
): Promise<void> {
  const { ctx, tx } = pc;
  const workspaceId = ctx.workspace.id;
  // Workspace-wide count — `page-components` is the plan cap
  // across every page in the workspace (see `page-component/update-order`).
  // Scoping to this page alone would let an import into an empty page
  // push the workspace past the cap.
  const [existingCount] = await tx
    .select({ count: count() })
    .from(pageComponent)
    .where(eq(pageComponent.workspaceId, workspaceId));
  const maxComponents = ctx.workspace.limits["page-components"];
  let remaining = maxComponents - (existingCount?.count ?? 0);

  for (const resource of phase.resources) {
    if (resource.status === "skipped") continue;

    try {
      const data = resource.data as {
        workspaceId: number;
        pageId: number;
        type: "static" | "monitor";
        monitorId: number | null;
        sourceMonitorId?: string | null;
        name: string;
        description: string | null;
        order: number;
        sourceGroupId: string | null;
      };

      if (data.type === "monitor") {
        if (data.sourceMonitorId && monitorIdMap) {
          data.monitorId = monitorIdMap.get(data.sourceMonitorId) ?? null;
        }
        if (!data.monitorId) {
          // Monitor wasn't imported — usually because the monitors
          // phase was skipped (e.g. `options.includeMonitors === false`)
          // or the monitor itself failed to import. We fall back to a
          // static component so the component still lands, but flag
          // the degrade so the summary doesn't quietly report a
          // "created" monitor component with no monitor attached.
          // `resource.error` is set even though the resource will end
          // up `created` — the other phase writers follow the same
          // convention when degrading.
          data.type = "static";
          resource.error = data.sourceMonitorId
            ? `Source monitor ${data.sourceMonitorId} was not imported; created as static instead.`
            : "No source monitor available; created as static instead.";
        }
      }

      const resolvedGroupId = data.sourceGroupId
        ? (groupIdMap.get(data.sourceGroupId) ?? null)
        : null;

      // Keyed on the group too: same-named components in different groups
      // ("API" under EU and US) are distinct and must not share an id.
      const existing = await tx
        .select()
        .from(pageComponent)
        .where(
          and(
            eq(pageComponent.name, data.name),
            eq(pageComponent.pageId, pageId),
            resolvedGroupId === null
              ? isNull(pageComponent.groupId)
              : eq(pageComponent.groupId, resolvedGroupId),
          ),
        )
        .get();

      if (existing) {
        componentIdMap.set(resource.sourceId, existing.id);
        resource.openstatusId = existing.id;
        resource.status = "skipped";
        continue;
      }

      if (remaining <= 0) {
        resource.status = "skipped";
        resource.error = `Skipped: would exceed component limit (${maxComponents})`;
        continue;
      }

      const [inserted] = await tx
        .insert(pageComponent)
        .values({
          workspaceId,
          pageId,
          type: data.type,
          monitorId: data.monitorId,
          name: data.name,
          description: data.description,
          order: data.order,
          groupId: resolvedGroupId,
        })
        .returning();

      if (!inserted) {
        resource.status = "failed";
        resource.error = "Insert returned no result";
        continue;
      }

      remaining--;
      componentIdMap.set(resource.sourceId, inserted.id);
      resource.openstatusId = inserted.id;
      resource.status = "created";

      await emitAudit(tx, ctx, {
        action: "page_component.create",
        entityType: "page_component",
        entityId: inserted.id,
        metadata: auditMeta(pc, {
          sourceId: resource.sourceId,
          pageId,
          type: data.type,
        }),
        after: inserted,
      });
    } catch (err) {
      resource.status = "failed";
      resource.error = err instanceof Error ? err.message : String(err);
    }
  }

  phase.status = computePhaseStatus(phase.resources);
}

// A same-title report counts as this incident only when its *earliest*
// update is at `firstUpdateDate` — a later update of another incident
// landing on that instant must not match.
async function findReportByFirstUpdate(
  tx: DB,
  args: {
    pageId: number;
    workspaceId: number;
    title: string;
    firstUpdateDate: Date;
  },
): Promise<{ id: number } | undefined> {
  const candidates = await tx
    .selectDistinct({ id: statusReport.id })
    .from(statusReport)
    .innerJoin(
      statusReportUpdate,
      eq(statusReportUpdate.statusReportId, statusReport.id),
    )
    .where(
      and(
        eq(statusReport.pageId, args.pageId),
        eq(statusReport.workspaceId, args.workspaceId),
        eq(statusReport.title, args.title),
        eq(statusReportUpdate.date, args.firstUpdateDate),
      ),
    )
    .all();
  for (const candidate of candidates) {
    const earliest = await tx
      .select({ date: statusReportUpdate.date })
      .from(statusReportUpdate)
      .where(eq(statusReportUpdate.statusReportId, candidate.id))
      .orderBy(asc(statusReportUpdate.date))
      .limit(1)
      .get();
    // The column stores whole seconds; provider dates may carry milliseconds.
    if (
      earliest?.date.getTime() ===
      Math.floor(args.firstUpdateDate.getTime() / 1000) * 1000
    ) {
      return candidate;
    }
  }
  return undefined;
}

export async function writeIncidentsPhase(
  pc: PhaseContext,
  phase: PhaseResult,
  pageId: number,
  componentIdMap: Map<string, number>,
): Promise<void> {
  const { ctx, tx } = pc;
  const workspaceId = ctx.workspace.id;
  const actorUserId = tryGetActorUserId(ctx.actor);

  for (const resource of phase.resources) {
    try {
      const data = resource.data as {
        report: {
          title: string;
          status: "investigating" | "identified" | "monitoring" | "resolved";
          workspaceId: number;
          pageId: number;
        };
        updates: Array<{
          status: "investigating" | "identified" | "monitoring" | "resolved";
          message: string;
          date: Date;
          componentImpacts?: UpdateComponentImpact[];
        }>;
        sourceComponentIds: string[];
      };

      // Idempotency by `(title, pageId, first update date)` so imports stay
      // re-runnable per `run.ts`'s phase-level recovery model. Title alone
      // collapses distinct incidents that share a generic name ("Degraded
      // performance"); the first update's date pins the match to one
      // incident, as `from/to` does for maintenances below.
      const firstUpdateDate = earliestDate(data.updates.map((u) => u.date));
      const existingReport = firstUpdateDate
        ? await findReportByFirstUpdate(tx, {
            pageId,
            workspaceId,
            title: data.report.title,
            firstUpdateDate,
          })
        : await tx
            .select({ id: statusReport.id })
            .from(statusReport)
            .where(
              and(
                eq(statusReport.pageId, pageId),
                eq(statusReport.workspaceId, workspaceId),
                eq(statusReport.title, data.report.title),
              ),
            )
            .get();

      if (existingReport) {
        resource.openstatusId = existingReport.id;
        resource.status = "skipped";
        // Reconcile component links on rerun. First run may have
        // written the report with a partial `componentIdMap` (some
        // components failed in their per-resource catch), so the link
        // set is a strict subset of `sourceComponentIds`. On rerun the
        // map is typically more complete — reinsert with
        // `onConflictDoNothing` so the composite PK dedupes already-
        // written pairs and new ones land.
        const reconciliationLinks = data.sourceComponentIds
          .map((sourceId) => componentIdMap.get(sourceId))
          .filter((id): id is number => id != null)
          .map((pageComponentId) => ({
            statusReportId: existingReport.id,
            pageComponentId,
          }));
        if (reconciliationLinks.length > 0) {
          await tx
            .insert(statusReportsToPageComponents)
            .values(reconciliationLinks)
            .onConflictDoNothing();
        }
        continue;
      }

      const reportId = await atomically(pc, async (rtx) => {
        const [insertedReport] = await rtx
          .insert(statusReport)
          .values({
            title: data.report.title,
            status: data.report.status,
            workspaceId,
            pageId,
            createdBy: actorUserId,
            updatedBy: actorUserId,
          })
          .returning();

        if (!insertedReport) throw new Error("Failed to insert status report");

        // membership = sourceComponentIds ∪ impact-named components, upholding
        // the invariant that every impact row's component is in the report set
        const memberSourceIds = new Set([
          ...data.sourceComponentIds,
          ...data.updates.flatMap((u) =>
            (u.componentImpacts ?? []).map((ci) => ci.sourceComponentId),
          ),
        ]);
        // distinct source ids can collapse onto one internal component (the
        // components phase dedupes by name+group+page) — dedupe to respect the PK
        const memberComponentIds = new Set<number>();
        for (const sourceCompId of memberSourceIds) {
          const osCompId = componentIdMap.get(sourceCompId);
          if (osCompId) memberComponentIds.add(osCompId);
        }
        const componentLinks = [...memberComponentIds].map(
          (pageComponentId) => ({
            statusReportId: insertedReport.id,
            pageComponentId,
          }),
        );

        await emitAudit(rtx, ctx, {
          action: "status_report.create",
          entityType: "status_report",
          entityId: insertedReport.id,
          metadata: auditMeta(pc, {
            sourceId: resource.sourceId,
            pageId,
            title: data.report.title,
          }),
          after: withPageComponentIds(
            insertedReport,
            componentLinks.map((l) => l.pageComponentId),
          ),
        });

        // Insert updates one-by-one so each inserted id pairs with its source
        // update's componentImpacts deterministically (batch `.returning()`
        // order is not a guarantee worth relying on).
        for (const u of data.updates) {
          const row = await rtx
            .insert(statusReportUpdate)
            .values({
              status: u.status,
              message: u.message,
              date: u.date,
              statusReportId: insertedReport.id,
              createdBy: actorUserId,
              updatedBy: actorUserId,
            })
            .returning()
            .get();

          // ids missing from `componentIdMap` get no impact row — same
          // partial-map caveat as the membership links. Collapsed source ids
          // (same internal component) keep the worst impact.
          const impactByComponent = new Map<number, PageComponentImpact>();
          for (const ci of u.componentImpacts ?? []) {
            const osCompId = componentIdMap.get(ci.sourceComponentId);
            if (!osCompId) continue;
            const prev = impactByComponent.get(osCompId);
            impactByComponent.set(
              osCompId,
              prev ? worstImpact([prev, ci.impact]) : ci.impact,
            );
          }
          const impactRows = [...impactByComponent].map(
            ([pageComponentId, impact]) => ({
              statusReportUpdateId: row.id,
              pageComponentId,
              impact,
            }),
          );
          if (impactRows.length > 0) {
            await rtx
              .insert(statusReportUpdateToPageComponents)
              .values(impactRows);
          }

          await emitAudit(rtx, ctx, {
            action: "status_report_update.create",
            entityType: "status_report_update",
            entityId: row.id,
            metadata: auditMeta(pc, {
              sourceId: resource.sourceId,
              statusReportId: insertedReport.id,
            }),
            after: withComponentImpacts(
              row,
              impactRows.map(({ pageComponentId, impact }) => ({
                pageComponentId,
                impact,
              })),
            ),
          });
        }

        if (componentLinks.length > 0) {
          await rtx
            .insert(statusReportsToPageComponents)
            .values(componentLinks);
        }

        return insertedReport.id;
      });

      resource.openstatusId = reportId;
      resource.status = "created";
    } catch (err) {
      resource.status = "failed";
      resource.error = err instanceof Error ? err.message : String(err);
    }
  }

  phase.status = computePhaseStatus(phase.resources);
}

export async function writeMaintenancesPhase(
  pc: PhaseContext,
  phase: PhaseResult,
  pageId: number,
  componentIdMap: Map<string, number>,
): Promise<void> {
  const { ctx, tx } = pc;
  const workspaceId = ctx.workspace.id;
  const actorUserId = tryGetActorUserId(ctx.actor);

  for (const resource of phase.resources) {
    try {
      const data = resource.data as {
        title: string;
        message: string;
        from: Date;
        to: Date;
        workspaceId: number;
        pageId: number;
        sourceComponentIds: string[];
      };

      // Idempotency by `(title, pageId, from, to)` — re-running an
      // import shouldn't create duplicate maintenance windows on each
      // pass. `title + pageId` alone could collide on unrelated future
      // maintenances sharing a name ("DB upgrade"), so the `from/to`
      // pair pins the match to a specific scheduled window. Same
      // reasoning as the status-report idempotency check above.
      const existing = await tx
        .select({ id: maintenance.id })
        .from(maintenance)
        .where(
          and(
            eq(maintenance.pageId, pageId),
            eq(maintenance.workspaceId, workspaceId),
            eq(maintenance.title, data.title),
            eq(maintenance.from, data.from),
            eq(maintenance.to, data.to),
          ),
        )
        .get();

      if (existing) {
        resource.openstatusId = existing.id;
        resource.status = "skipped";
        // Same reconciliation rationale as `writeIncidentsPhase` — a
        // partial `componentIdMap` on the first run means the link
        // set may be incomplete, and the composite PK on
        // `(maintenanceId, pageComponentId)` makes the re-insert a
        // no-op for pairs that already exist.
        const reconciliationLinks = data.sourceComponentIds
          .map((sourceId) => componentIdMap.get(sourceId))
          .filter((id): id is number => id != null)
          .map((pageComponentId) => ({
            maintenanceId: existing.id,
            pageComponentId,
          }));
        if (reconciliationLinks.length > 0) {
          await tx
            .insert(maintenancesToPageComponents)
            .values(reconciliationLinks)
            .onConflictDoNothing();
        }
        continue;
      }

      const maintenanceId = await atomically(pc, async (rtx) => {
        const [inserted] = await rtx
          .insert(maintenance)
          .values({
            title: data.title,
            message: data.message,
            from: data.from,
            to: data.to,
            workspaceId,
            pageId,
            createdBy: actorUserId,
            updatedBy: actorUserId,
          })
          .returning();

        if (!inserted) throw new Error("Failed to insert maintenance");

        // the message is the first timeline update; the announcement time
        // of imported history is unknown, so it is dated at the window start
        const [insertedUpdate] = await rtx
          .insert(maintenanceUpdate)
          .values({
            maintenanceId: inserted.id,
            message: data.message,
            date: data.from,
            createdBy: actorUserId,
            updatedBy: actorUserId,
          })
          .returning();

        // distinct source ids can collapse onto one internal component —
        // dedupe to respect the composite PK
        const memberComponentIds = new Set<number>();
        for (const sourceCompId of data.sourceComponentIds) {
          const osCompId = componentIdMap.get(sourceCompId);
          if (osCompId) memberComponentIds.add(osCompId);
        }
        const componentLinks = [...memberComponentIds].map(
          (pageComponentId) => ({
            maintenanceId: inserted.id,
            pageComponentId,
          }),
        );
        if (componentLinks.length > 0) {
          await rtx.insert(maintenancesToPageComponents).values(componentLinks);
        }

        await emitAudit(rtx, ctx, {
          action: "maintenance.create",
          entityType: "maintenance",
          entityId: inserted.id,
          metadata: auditMeta(pc, {
            sourceId: resource.sourceId,
            pageId,
            title: data.title,
          }),
          after: inserted,
        });
        if (insertedUpdate) {
          await emitAudit(rtx, ctx, {
            action: "maintenance_update.create",
            entityType: "maintenance_update",
            entityId: insertedUpdate.id,
            metadata: auditMeta(pc, {
              sourceId: resource.sourceId,
              maintenanceId: inserted.id,
            }),
            after: insertedUpdate,
          });
        }

        return inserted.id;
      });

      resource.openstatusId = maintenanceId;
      resource.status = "created";
    } catch (err) {
      resource.status = "failed";
      resource.error = err instanceof Error ? err.message : String(err);
    }
  }

  phase.status = computePhaseStatus(phase.resources);
}

export async function writeMonitorsPhase(
  pc: PhaseContext,
  phase: PhaseResult,
  monitorIdMap: Map<string, number>,
): Promise<void> {
  const { ctx, tx } = pc;
  const workspaceId = ctx.workspace.id;
  const limits = ctx.workspace.limits;

  const [monitorCount] = await tx
    .select({ count: count() })
    .from(monitor)
    .where(
      and(eq(monitor.workspaceId, workspaceId), isNull(monitor.deletedAt)),
    );
  const maxMonitors = limits.monitors;
  const remaining = maxMonitors - (monitorCount?.count ?? 0);

  if (remaining <= 0) {
    for (const resource of phase.resources) {
      resource.status = "skipped";
      resource.error = `Skipped: monitor limit reached (${maxMonitors})`;
    }
    phase.status = computePhaseStatus(phase.resources);
    return;
  }

  let importedCount = 0;
  for (const resource of phase.resources) {
    if (importedCount >= remaining) {
      resource.status = "skipped";
      resource.error = `Skipped: would exceed monitor limit (${maxMonitors})`;
      continue;
    }

    try {
      const data = resource.data as {
        workspaceId: number;
        jobType: string;
        periodicity: string;
        status: string;
        active: boolean;
        regions: string;
        url: string;
        name: string;
        description: string;
        headers: string;
        body: string;
        method: string;
        timeout: number;
        followRedirects?: boolean;
        sourceMonitorGroupId: string | null;
      };

      // Idempotency: same url + name in the workspace (active only). Url
      // alone collapses distinct source checks against one endpoint, and
      // components linked to the second would point at the first.
      const existing = await tx
        .select()
        .from(monitor)
        .where(
          and(
            eq(monitor.url, data.url),
            eq(monitor.name, data.name),
            eq(monitor.workspaceId, workspaceId),
            isNull(monitor.deletedAt),
          ),
        )
        .get();

      if (existing) {
        monitorIdMap.set(resource.sourceId, existing.id);
        resource.openstatusId = existing.id;
        resource.status = "skipped";
        continue;
      }

      const periodicity = clampPeriodicity(
        data.periodicity,
        limits.periodicity,
      );

      const [inserted] = await tx
        .insert(monitor)
        .values({
          workspaceId,
          jobType: data.jobType as
            | "http"
            | "tcp"
            | "icmp"
            | "grpc"
            | "udp"
            | "dns"
            | "ssl",
          periodicity: periodicity as
            | "30s"
            | "1m"
            | "5m"
            | "10m"
            | "30m"
            | "1h"
            | "other",
          status: "active",
          active: data.active,
          regions: uniqueRegions(data.regions).join(","),
          url: data.url,
          name: data.name,
          description: data.description,
          headers: data.headers,
          body: data.body,
          method: data.method as
            | "GET"
            | "POST"
            | "HEAD"
            | "PUT"
            | "PATCH"
            | "DELETE"
            | "TRACE"
            | "CONNECT"
            | "OPTIONS",
          timeout: data.timeout,
          followRedirects: data.followRedirects,
        })
        .returning();

      if (!inserted) {
        resource.status = "failed";
        resource.error = "Insert returned no result";
        continue;
      }

      monitorIdMap.set(resource.sourceId, inserted.id);
      resource.openstatusId = inserted.id;
      resource.status = "created";
      importedCount++;

      await emitAudit(tx, ctx, {
        action: "monitor.create",
        entityType: "monitor",
        entityId: inserted.id,
        metadata: auditMeta(pc, {
          sourceId: resource.sourceId,
          url: data.url,
          jobType: data.jobType,
        }),
        after: inserted,
      });
    } catch (err) {
      resource.status = "failed";
      resource.error = err instanceof Error ? err.message : String(err);
    }
  }

  phase.status = computePhaseStatus(phase.resources);
}

const SUBSCRIBER_WRITE_CHUNK = 100;
// Three bound values per link, against SQLite's limit of 32,766 per statement.
const LINK_WRITE_CHUNK = 1_000;

/** Writes the resources as one unit; if that fails, each one on its own. */
async function writeSubscribers(
  pc: PhaseContext,
  resources: PhaseResult["resources"],
  pageId: number,
  componentIdMap: Map<string, number>,
): Promise<void> {
  try {
    const { items, created, subscriberIds } = await atomically(
      pc,
      async (tx) => {
        const items = resources.map((resource) => {
          const data = resource.data as {
            email: string;
            pageId: number;
            confirmed: boolean;
            sourceComponentIds: string[];
          };
          return { resource, data, email: data.email.toLowerCase() };
        });

        // Unsubscribed ones included; the oldest row wins.
        const existing = await tx
          .select({ id: pageSubscriber.id, email: pageSubscriber.email })
          .from(pageSubscriber)
          .where(
            and(
              eq(pageSubscriber.pageId, pageId),
              eq(pageSubscriber.channelType, "email"),
              inArray(
                pageSubscriber.email,
                items.map((item) => item.email),
              ),
            ),
          )
          .orderBy(asc(pageSubscriber.id))
          .all();
        const subscriberIds = new Map<string | null, number>();
        for (const { id, email } of existing) {
          if (!subscriberIds.has(email)) subscriberIds.set(email, id);
        }

        // A repeated email is created once; the repeats only add their links.
        const created = new Map<string, (typeof items)[number]>();
        for (const item of items) {
          if (!subscriberIds.has(item.email) && !created.has(item.email)) {
            created.set(item.email, item);
          }
        }

        const rows =
          created.size > 0
            ? await tx
                .insert(pageSubscriber)
                .values(
                  [...created.values()].map(({ email, data }) => ({
                    email,
                    pageId,
                    channelType: "email" as const,
                    source: "import" as const,
                    token: crypto.randomUUID(),
                    acceptedAt: data.confirmed ? new Date() : undefined,
                  })),
                )
                .returning()
            : [];
        for (const { id, email } of rows) subscriberIds.set(email, id);

        // Existing subscribers too, same rationale as `writeIncidentsPhase`: a
        // partial `componentIdMap` on the first run left their links incomplete.
        const links = items.flatMap(({ email, data }) => {
          const pageSubscriberId = subscriberIds.get(email);
          if (pageSubscriberId === undefined) {
            throw new Error("Insert returned no result");
          }
          return data.sourceComponentIds
            .map((sourceId) => componentIdMap.get(sourceId))
            .filter((id): id is number => id != null)
            .map((pageComponentId) => ({ pageSubscriberId, pageComponentId }));
        });
        for (let i = 0; i < links.length; i += LINK_WRITE_CHUNK) {
          await tx
            .insert(pageSubscriberToPageComponent)
            .values(links.slice(i, i + LINK_WRITE_CHUNK))
            .onConflictDoNothing();
        }

        await emitAudit(
          tx,
          pc.ctx,
          // Strip `token` — it's the unsubscribe / management capability
          // link. Everything else on the row is fine to audit.
          rows.map(({ token: _token, ...safe }) => ({
            action: "page_subscriber.create" as const,
            entityType: "page_subscriber" as const,
            entityId: safe.id,
            metadata: auditMeta(pc, {
              sourceId: created.get(safe.email ?? "")?.resource.sourceId,
              pageId,
              email: safe.email,
            }),
            after: safe,
          })),
        );

        return { items, created, subscriberIds };
      },
    );

    for (const item of items) {
      item.resource.openstatusId = subscriberIds.get(item.email);
      item.resource.status =
        created.get(item.email) === item ? "created" : "skipped";
    }
  } catch (err) {
    if (resources.length > 1) {
      for (const resource of resources) {
        await writeSubscribers(pc, [resource], pageId, componentIdMap);
      }
      return;
    }
    for (const resource of resources) {
      resource.status = "failed";
      resource.error = err instanceof Error ? err.message : String(err);
    }
  }
}

// TODO: migrate to new `pageSubscription` + `pageSubscriptionToPageComponent` tables
export async function writeSubscribersPhase(
  pc: PhaseContext,
  phase: PhaseResult,
  pageId: number,
  componentIdMap: Map<string, number>,
): Promise<void> {
  for (let i = 0; i < phase.resources.length; i += SUBSCRIBER_WRITE_CHUNK) {
    await writeSubscribers(
      pc,
      phase.resources.slice(i, i + SUBSCRIBER_WRITE_CHUNK),
      pageId,
      componentIdMap,
    );
  }

  phase.status = computePhaseStatus(phase.resources);
}
