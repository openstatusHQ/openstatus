import { pagePolicyConfigurationSchema } from "@openstatus/db/src/schema/sla_policies/validation";

import type { PublicPageTree } from "../public-status-page/internal";
import {
  combinedDowntimeMs,
  getEvents,
  type SlaMonth,
  slaMonth,
} from "../status-timeline";
import type { SlaPolicyRow } from "./internal";

/**
 * Combined availability of a page over [start, end) against a page policy.
 * The range is cut to when the page was created; null when nothing is left.
 */
export function pageSlaForRange(
  tree: Pick<
    PublicPageTree,
    "createdAt" | "maintenances" | "statusReports" | "pageComponents"
  >,
  policy: Pick<SlaPolicyRow, "target" | "configuration">,
  range: { start: number; end: number; now: number },
): SlaMonth | null {
  const { impactWeights } = pagePolicyConfigurationSchema.parse(
    policy.configuration,
  );
  const start = Math.max(range.start, tree.createdAt?.getTime() ?? 0);
  const end = Math.min(range.end, range.now);
  if (end <= start) return null;
  const pastDays = Math.ceil((range.now - start) / 86_400_000) + 7;
  const components = tree.pageComponents.map((c) => ({
    events: getEvents({
      maintenances: tree.maintenances,
      incidents: c.monitor?.monitorIncidents ?? [],
      reports: tree.statusReports,
      pageComponentId: c.id,
      monitorId: c.monitorId ?? undefined,
      componentType: c.type,
      pastDays,
    }),
    reportsOnly: c.type === "static",
  }));
  return slaMonth(
    combinedDowntimeMs(
      components,
      { start, end, now: range.now },
      impactWeights,
    ),
    end - start,
    policy.target,
  );
}
