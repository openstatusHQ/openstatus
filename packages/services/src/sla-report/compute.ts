import {
  and,
  eq,
  gt,
  inArray,
  isNotNull,
  isNull,
  lt,
  or,
} from "@openstatus/db";
import {
  monitorIncidentTable,
  monitorMaintenanceWindow,
  monitorMaintenanceWindowToMonitor,
} from "@openstatus/db/src/schema";
import type { SlaPolicyType } from "@openstatus/db/src/schema/sla_policies/constants";
import { pagePolicyConfigurationSchema } from "@openstatus/db/src/schema/sla_policies/validation";
import type { SlaReportSnapshot } from "@openstatus/db/src/schema/sla_reports/validation";

import type { DB } from "../context";
import { NotFoundError, ValidationError } from "../errors";
import { monthRange } from "../frozen-uptime/compute";
import { canonicalTimeZone } from "../frozen-uptime/months";
import { findPageTreeById } from "../public-status-page/internal";
import { resolveSlaPolicy } from "../sla-policy/internal";
import {
  downtimeIntervals,
  getEvents,
  mergedDowntimeMs,
  policyImpactWeight,
  slaMonth,
} from "../status-timeline";

/** What a publication freezes, before it has a version and recipients. */
export type SlaReportFigures = Omit<
  Extract<SlaReportSnapshot, { type: "page" }>,
  "version" | "sentTo"
> & {
  /** the period has ended; only then can it be published */
  closed: boolean;
};

/** The period's figures and lists as they stand now. */
export async function computeSlaReport(args: {
  db: DB;
  workspaceId: number;
  type: SlaPolicyType;
  entityId: number;
  period: string;
  now?: Date;
}): Promise<SlaReportFigures> {
  const { db, workspaceId } = args;
  if (args.type !== "page") {
    throw new ValidationError("Reports exist for status pages only.");
  }
  const tree = await findPageTreeById(db, args.entityId);
  if (!tree || tree.workspaceId !== workspaceId) {
    throw new NotFoundError("page", args.entityId);
  }
  const policy = await resolveSlaPolicy({
    db,
    workspaceId,
    type: "page",
    policyId: tree.slaPolicyId,
  });
  if (!policy) {
    throw new ValidationError("This status page has no SLA policy.");
  }
  const { impactWeights } = pagePolicyConfigurationSchema.parse(
    policy.configuration,
  );
  const nowMs = (args.now ?? new Date()).getTime();
  const timeZone = canonicalTimeZone(tree.defaultTimezone) ?? "UTC";
  const range = monthRange(`${args.period}-01`, timeZone);
  const start = Math.max(range.start, tree.createdAt?.getTime() ?? 0);
  const end = Math.min(range.end, nowMs);
  if (end <= start) {
    throw new ValidationError(
      "Nothing was measured in this period: it lies before the page existed or has not started.",
    );
  }
  const window = { start, end, now: nowMs };
  const from = new Date(start);
  const to = new Date(end);

  const impactWeight = policyImpactWeight(impactWeights);
  const pastDays = Math.ceil((nowMs - start) / 86_400_000) + 7;
  const outages = tree.pageComponents.flatMap((c) =>
    downtimeIntervals(
      getEvents({
        maintenances: tree.maintenances,
        incidents: c.monitor?.monitorIncidents ?? [],
        reports: tree.statusReports,
        pageComponentId: c.id,
        monitorId: c.monitorId ?? undefined,
        componentType: c.type,
        pastDays,
      }),
      window,
      c.type === "static",
      impactWeight,
    ).map((iv) => ({ ...iv, component: c.name })),
  );
  const downtimeMs = mergedDowntimeMs(outages);
  const month = slaMonth(downtimeMs, end - start, policy.target);
  if (!month) throw new ValidationError("Nothing was measured in this period.");

  const componentOf = new Map(
    tree.pageComponents.flatMap((c) =>
      c.monitorId !== null ? [[c.monitorId, c.name] as const] : [],
    ),
  );
  const monitorIds = [...componentOf.keys()];
  // the page tree leaves excused outages out, so they are read on their own
  const excusedRows =
    monitorIds.length === 0
      ? []
      : await db
          .select()
          .from(monitorIncidentTable)
          .where(
            and(
              eq(monitorIncidentTable.workspaceId, workspaceId),
              inArray(monitorIncidentTable.monitorId, monitorIds),
              isNotNull(monitorIncidentTable.excusedAt),
              lt(monitorIncidentTable.startedAt, to),
              or(
                isNull(monitorIncidentTable.resolvedAt),
                gt(monitorIncidentTable.resolvedAt, from),
              ),
            ),
          )
          .orderBy(monitorIncidentTable.startedAt)
          .all();
  const windowRows =
    monitorIds.length === 0
      ? []
      : await db
          .selectDistinct({
            id: monitorMaintenanceWindow.id,
            title: monitorMaintenanceWindow.title,
            mode: monitorMaintenanceWindow.mode,
            createdAt: monitorMaintenanceWindow.createdAt,
            from: monitorMaintenanceWindow.from,
            to: monitorMaintenanceWindow.to,
          })
          .from(monitorMaintenanceWindowToMonitor)
          .innerJoin(
            monitorMaintenanceWindow,
            eq(
              monitorMaintenanceWindow.id,
              monitorMaintenanceWindowToMonitor.monitorMaintenanceWindowId,
            ),
          )
          .where(
            and(
              eq(monitorMaintenanceWindow.workspaceId, workspaceId),
              inArray(monitorMaintenanceWindowToMonitor.monitorId, monitorIds),
              lt(monitorMaintenanceWindow.from, to),
              gt(monitorMaintenanceWindow.to, from),
            ),
          )
          .orderBy(monitorMaintenanceWindow.from)
          .all();

  return {
    type: "page",
    entity: { name: tree.title },
    policy: { id: policy.id, name: policy.name, target: policy.target },
    measure: "outages",
    timeZone,
    from,
    to,
    availability: month.percentage,
    downtimeMs: month.downtimeMs,
    totalMs: month.totalMs,
    met: month.met,
    impactWeights,
    outages: outages
      .map((o) => ({
        component: o.component,
        weight: o.weight,
        from: new Date(o.from),
        to: new Date(o.to),
      }))
      .sort((a, b) => a.from.getTime() - b.from.getTime()),
    excused: excusedRows.map((r) => ({
      component: componentOf.get(r.monitorId ?? -1) ?? "",
      reason: r.excusedReason,
      from: r.startedAt,
      to: r.resolvedAt ?? to,
    })),
    windows: windowRows.map(({ id: _, ...w }) => w),
    maintenances: tree.maintenances
      .filter((m) => m.from < to && m.to > from)
      .map((m) => ({
        title: m.title,
        createdAt: m.createdAt ?? m.from,
        from: m.from,
        to: m.to,
      }))
      .sort((a, b) => a.from.getTime() - b.from.getTime()),
    closed: range.end <= nowMs,
  };
}
