import { and, eq, inArray, isNull } from "@openstatus/db";
import { monitor, selectMonitorSchema } from "@openstatus/db/src/schema";

import { emitAudit } from "../audit";
import { requireScope } from "../auth";
import { type ServiceContext, withTransaction } from "../context";
import { ValidationError } from "../errors";
import type { Monitor } from "../types";
import { emitEvent, emitEvents } from "../webhook/emit";
import { heartbeatConfigChanged, syncHeartbeatDeadline } from "./heartbeat";
import {
  assertDegradedWithinTimeout,
  assertHeartbeatNotPublic,
  assertSchedulingWithinPlan,
  dropStoredRetiredRegions,
  getMonitorInWorkspace,
  headersToDbJson,
  monitorAuditSnapshot,
  pruneRegionStatuses,
  serialiseAssertions,
  resetMonitorsForPause,
} from "./internal";
import {
  BulkUpdateMonitorsInput,
  UpdateMonitorConfigInput,
  UpdateMonitorFollowRedirectsInput,
  UpdateMonitorGeneralInput,
  UpdateMonitorOtelInput,
  UpdateMonitorResponseTimeInput,
  UpdateMonitorRetryInput,
} from "./schemas";
import { assertMonitorUrlSafe } from "./url-safety";

/**
 * Apply a whole-object patch in a single UPDATE. `undefined` fields are
 * left untouched; `degradedAfter: null` clears the column.
 */
export async function updateMonitorConfig(args: {
  ctx: ServiceContext;
  input: UpdateMonitorConfigInput;
}): Promise<Monitor> {
  const { ctx } = args;
  requireScope(ctx, "monitors:write");
  const input = UpdateMonitorConfigInput.parse(args.input);

  return withTransaction(ctx, async (tx) => {
    const existing = await getMonitorInWorkspace({
      tx,
      id: input.id,
      workspaceId: ctx.workspace.id,
    });

    if (input.url !== undefined) {
      // `jobType` is absent from this patch, so the stored type decides.
      assertMonitorUrlSafe({ jobType: existing.jobType, url: input.url });
    }
    const touchesHeartbeat =
      input.heartbeatPeriod !== undefined || input.heartbeatGrace !== undefined;
    if (touchesHeartbeat && existing.jobType !== "heartbeat") {
      throw new ValidationError(
        `Monitor ${existing.id} is not a heartbeat monitor`,
      );
    }
    // Same invariants as create: a heartbeat has no target and no schedule,
    // which keeps it out of every checker cron.
    if (
      existing.jobType === "heartbeat" &&
      ((input.url !== undefined && input.url !== "") ||
        (input.periodicity !== undefined && input.periodicity !== "other") ||
        (input.regions !== undefined && input.regions.length > 0))
    ) {
      throw new ValidationError(
        "Heartbeat monitors cannot have a URL, periodicity or regions",
      );
    }
    assertHeartbeatNotPublic(existing, input.public);
    // Either field may arrive alone: the other one is the stored value.
    if (input.timeout !== undefined || input.degradedAfter !== undefined) {
      assertDegradedWithinTimeout({
        timeout: input.timeout ?? existing.timeout,
        degradedAfter:
          input.degradedAfter !== undefined
            ? input.degradedAfter
            : existing.degradedAfter,
      });
    }
    const regions =
      input.regions === undefined
        ? undefined
        : dropStoredRetiredRegions(input.regions, existing.regions);
    assertSchedulingWithinPlan(
      ctx.workspace.limits,
      { periodicity: input.periodicity, regions },
      existing.regions,
    );

    const values: Record<string, unknown> = { updatedAt: new Date() };
    if (input.name !== undefined) values.name = input.name;
    if (input.url !== undefined) values.url = input.url;
    if (input.method !== undefined) values.method = input.method;
    if (input.headers !== undefined) {
      values.headers = headersToDbJson(input.headers);
    }
    if (input.body !== undefined) values.body = input.body;
    if (input.assertions !== undefined) {
      values.assertions = serialiseAssertions(input.assertions);
    }
    if (input.active !== undefined) values.active = input.active;
    if (input.periodicity !== undefined) values.periodicity = input.periodicity;
    if (regions !== undefined) values.regions = regions.join(",");
    if (input.description !== undefined) values.description = input.description;
    if (input.public !== undefined) values.public = input.public;
    if (input.timeout !== undefined) values.timeout = input.timeout;
    if (input.degradedAfter !== undefined) {
      values.degradedAfter = input.degradedAfter;
    }
    if (input.retry !== undefined) values.retry = input.retry;
    if (input.followRedirects !== undefined) {
      values.followRedirects = input.followRedirects;
    }
    if (input.grpcService !== undefined) values.grpcService = input.grpcService;
    if (input.grpcTls !== undefined) values.grpcTls = input.grpcTls;
    if (input.otelEndpoint !== undefined) {
      values.otelEndpoint = input.otelEndpoint;
    }
    if (input.otelHeaders !== undefined) {
      values.otelHeaders = headersToDbJson(input.otelHeaders);
    }
    if (input.heartbeatPeriod !== undefined) {
      values.heartbeatPeriod = input.heartbeatPeriod;
    }
    if (input.heartbeatGrace !== undefined) {
      values.heartbeatGrace = input.heartbeatGrace;
    }

    if (existing.active && input.active === false) {
      await resetMonitorsForPause({ tx, ctx, monitorIds: [existing.id] });
    }
    const updated = await tx
      .update(monitor)
      .set(values)
      .where(eq(monitor.id, existing.id))
      .returning()
      .get();
    await pruneRegionStatuses({ tx, before: existing, after: updated });

    if (!existing.active && updated.active) {
      await syncHeartbeatDeadline({ tx, row: updated, anchor: "now" });
    } else if (heartbeatConfigChanged(existing, updated)) {
      await syncHeartbeatDeadline({ tx, row: updated, anchor: "last-ping" });
    }

    await emitAudit(tx, ctx, {
      action: "monitor.update",
      entityType: "monitor",
      entityId: existing.id,
      before: await monitorAuditSnapshot(existing),
      after: await monitorAuditSnapshot(updated),
    });
    await emitEvent(tx, ctx, {
      type: "monitor.updated",
      data: { monitor: String(existing.id) },
    });

    return selectMonitorSchema.parse(updated);
  });
}

/**
 * Update a monitor's "general" fields — name / endpoint / method / headers /
 * body / assertions / active. Mirrors the tRPC `updateGeneral` surface and
 * intentionally allows jobType switching (e.g. HTTP → TCP) to preserve the
 * existing dashboard flow.
 */
export async function updateMonitorGeneral(args: {
  ctx: ServiceContext;
  input: UpdateMonitorGeneralInput;
}): Promise<Monitor> {
  const { ctx } = args;
  requireScope(ctx, "monitors:write");
  const input = UpdateMonitorGeneralInput.parse(args.input);
  assertMonitorUrlSafe({ jobType: input.jobType, url: input.url });

  return withTransaction(ctx, async (tx) => {
    const existing = await getMonitorInWorkspace({
      tx,
      id: input.id,
      workspaceId: ctx.workspace.id,
    });
    if (
      (existing.jobType === "heartbeat") !==
      (input.jobType === "heartbeat")
    ) {
      throw new ValidationError(
        "A monitor cannot be switched to or from the heartbeat type",
      );
    }
    const touchesHeartbeat =
      input.heartbeatPeriod !== undefined || input.heartbeatGrace !== undefined;
    if (touchesHeartbeat && existing.jobType !== "heartbeat") {
      throw new ValidationError(
        `Monitor ${existing.id} is not a heartbeat monitor`,
      );
    }

    if (existing.active && input.active === false) {
      await resetMonitorsForPause({ tx, ctx, monitorIds: [existing.id] });
    }
    const updated = await tx
      .update(monitor)
      .set({
        name: input.name,
        jobType: input.jobType,
        url: input.jobType === "heartbeat" ? "" : input.url,
        method: input.method,
        headers: headersToDbJson(input.headers),
        body: input.body,
        active: input.active,
        assertions: serialiseAssertions(input.assertions),
        ...(input.grpcService !== undefined
          ? { grpcService: input.grpcService }
          : {}),
        ...(input.grpcTls !== undefined ? { grpcTls: input.grpcTls } : {}),
        ...(input.heartbeatPeriod !== undefined
          ? { heartbeatPeriod: input.heartbeatPeriod }
          : {}),
        ...(input.heartbeatGrace !== undefined
          ? { heartbeatGrace: input.heartbeatGrace }
          : {}),
        updatedAt: new Date(),
      })
      .where(eq(monitor.id, existing.id))
      .returning()
      .get();

    if (!existing.active && updated.active) {
      await syncHeartbeatDeadline({ tx, row: updated, anchor: "now" });
    } else if (heartbeatConfigChanged(existing, updated)) {
      await syncHeartbeatDeadline({ tx, row: updated, anchor: "last-ping" });
    }

    await emitAudit(tx, ctx, {
      action: "monitor.update",
      entityType: "monitor",
      entityId: existing.id,
      before: await monitorAuditSnapshot(existing),
      after: await monitorAuditSnapshot(updated),
    });
    await emitEvent(tx, ctx, {
      type: "monitor.updated",
      data: { monitor: String(existing.id) },
    });

    return selectMonitorSchema.parse(updated);
  });
}

export async function updateMonitorRetry(args: {
  ctx: ServiceContext;
  input: UpdateMonitorRetryInput;
}): Promise<void> {
  const { ctx } = args;
  requireScope(ctx, "monitors:write");
  const input = UpdateMonitorRetryInput.parse(args.input);
  await withTransaction(ctx, async (tx) => {
    const existing = await getMonitorInWorkspace({
      tx,
      id: input.id,
      workspaceId: ctx.workspace.id,
    });
    const updated = await tx
      .update(monitor)
      .set({ retry: input.retry, updatedAt: new Date() })
      .where(eq(monitor.id, existing.id))
      .returning()
      .get();
    await emitAudit(tx, ctx, {
      action: "monitor.update",
      entityType: "monitor",
      entityId: existing.id,
      before: await monitorAuditSnapshot(existing),
      after: await monitorAuditSnapshot(updated),
    });
    await emitEvent(tx, ctx, {
      type: "monitor.updated",
      data: { monitor: String(existing.id) },
    });
  });
}

export async function updateMonitorFollowRedirects(args: {
  ctx: ServiceContext;
  input: UpdateMonitorFollowRedirectsInput;
}): Promise<void> {
  const { ctx } = args;
  requireScope(ctx, "monitors:write");
  const input = UpdateMonitorFollowRedirectsInput.parse(args.input);
  await withTransaction(ctx, async (tx) => {
    const existing = await getMonitorInWorkspace({
      tx,
      id: input.id,
      workspaceId: ctx.workspace.id,
    });
    const updated = await tx
      .update(monitor)
      .set({ followRedirects: input.followRedirects, updatedAt: new Date() })
      .where(eq(monitor.id, existing.id))
      .returning()
      .get();
    await emitAudit(tx, ctx, {
      action: "monitor.update",
      entityType: "monitor",
      entityId: existing.id,
      before: await monitorAuditSnapshot(existing),
      after: await monitorAuditSnapshot(updated),
    });
    await emitEvent(tx, ctx, {
      type: "monitor.updated",
      data: { monitor: String(existing.id) },
    });
  });
}

export async function updateMonitorOtel(args: {
  ctx: ServiceContext;
  input: UpdateMonitorOtelInput;
}): Promise<void> {
  const { ctx } = args;
  requireScope(ctx, "monitors:write");
  const input = UpdateMonitorOtelInput.parse(args.input);
  await withTransaction(ctx, async (tx) => {
    const existing = await getMonitorInWorkspace({
      tx,
      id: input.id,
      workspaceId: ctx.workspace.id,
    });
    const updated = await tx
      .update(monitor)
      .set({
        otelEndpoint: input.otelEndpoint,
        otelHeaders: headersToDbJson(input.otelHeaders),
        updatedAt: new Date(),
      })
      .where(eq(monitor.id, existing.id))
      .returning()
      .get();
    await emitAudit(tx, ctx, {
      action: "monitor.update",
      entityType: "monitor",
      entityId: existing.id,
      before: await monitorAuditSnapshot(existing),
      after: await monitorAuditSnapshot(updated),
    });
    await emitEvent(tx, ctx, {
      type: "monitor.updated",
      data: { monitor: String(existing.id) },
    });
  });
}

export async function updateMonitorResponseTime(args: {
  ctx: ServiceContext;
  input: UpdateMonitorResponseTimeInput;
}): Promise<void> {
  const { ctx } = args;
  requireScope(ctx, "monitors:write");
  const input = UpdateMonitorResponseTimeInput.parse(args.input);
  await withTransaction(ctx, async (tx) => {
    const existing = await getMonitorInWorkspace({
      tx,
      id: input.id,
      workspaceId: ctx.workspace.id,
    });
    // An omitted threshold keeps the stored one, so that is what is checked.
    assertDegradedWithinTimeout({
      timeout: input.timeout,
      degradedAfter:
        input.degradedAfter !== undefined
          ? input.degradedAfter
          : existing.degradedAfter,
    });
    const updated = await tx
      .update(monitor)
      .set({
        timeout: input.timeout,
        degradedAfter: input.degradedAfter,
        updatedAt: new Date(),
      })
      .where(eq(monitor.id, existing.id))
      .returning()
      .get();
    await emitAudit(tx, ctx, {
      action: "monitor.update",
      entityType: "monitor",
      entityId: existing.id,
      before: await monitorAuditSnapshot(existing),
      after: await monitorAuditSnapshot(updated),
    });
    await emitEvent(tx, ctx, {
      type: "monitor.updated",
      data: { monitor: String(existing.id) },
    });
  });
}

/**
 * Batched update of `public` / `active` across multiple monitors. All ids
 * must be in the caller's workspace and not soft-deleted; no per-row
 * not-found check (matches the pre-migration behaviour — missing ids are
 * silently ignored).
 */
export async function bulkUpdateMonitors(args: {
  ctx: ServiceContext;
  input: BulkUpdateMonitorsInput;
}): Promise<void> {
  const { ctx } = args;
  requireScope(ctx, "monitors:write");
  const input = BulkUpdateMonitorsInput.parse(args.input);
  if (input.public === undefined && input.active === undefined) return;

  await withTransaction(ctx, async (tx) => {
    // Fetch current rows so per-monitor audit entries carry a real
    // `before` snapshot — the diff is the only way readers can tell
    // which flag actually flipped for each row.
    const existingRows = await tx
      .select()
      .from(monitor)
      .where(
        and(
          inArray(monitor.id, input.ids),
          eq(monitor.workspaceId, ctx.workspace.id),
          isNull(monitor.deletedAt),
        ),
      )
      .all();
    if (existingRows.length === 0) return;
    for (const row of existingRows) assertHeartbeatNotPublic(row, input.public);

    const set: Record<string, unknown> = { updatedAt: new Date() };
    if (input.public !== undefined) set.public = input.public;
    if (input.active !== undefined) set.active = input.active;
    if (input.active === false) {
      await resetMonitorsForPause({
        tx,
        ctx,
        monitorIds: existingRows.filter((r) => r.active).map((r) => r.id),
      });
    }

    // `.returning()` the full rows that actually matched so the audit
    // loop below attributes only what we wrote and carries the new
    // snapshot for each monitor.
    const updatedRows = await tx
      .update(monitor)
      .set(set)
      .where(
        and(
          inArray(
            monitor.id,
            existingRows.map((r) => r.id),
          ),
          eq(monitor.workspaceId, ctx.workspace.id),
          isNull(monitor.deletedAt),
        ),
      )
      .returning()
      .all();

    const existingById = new Map(existingRows.map((r) => [r.id, r]));
    for (const updated of updatedRows) {
      // `updatedRows` is a strict subset of `existingRows` (same WHERE
      // + ids derived from `existingRows`), so the lookup always hits.
      // If it ever doesn't, the update violated that invariant and we
      // shouldn't emit an audit row at all.
      const before = existingById.get(updated.id);
      if (!before) continue;
      if (!before.active && updated.active) {
        await syncHeartbeatDeadline({ tx, row: updated, anchor: "now" });
      }
      await emitAudit(tx, ctx, {
        action: "monitor.update",
        entityType: "monitor",
        entityId: updated.id,
        before: await monitorAuditSnapshot(before),
        after: await monitorAuditSnapshot(updated),
      });
    }
    await emitEvents(
      tx,
      ctx,
      updatedRows.map(({ id }) => ({
        type: "monitor.updated" as const,
        data: { monitor: String(id) },
      })),
    );
  });
}
