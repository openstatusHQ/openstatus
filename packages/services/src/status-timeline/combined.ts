import type { PageComponentImpact } from "@openstatus/db/src/schema/page_components/constants";
import type { ImpactWeights } from "@openstatus/db/src/schema/sla_policies/validation";

import { mergedDowntimeMs } from "./downtime";
import type { Event } from "./events";
import { downtimeIntervals, floorPct, type UptimeWindow } from "./uptime";

export function policyImpactWeight(weights: ImpactWeights) {
  return (impact: PageComponentImpact): number => {
    if (impact === "major_outage") return weights.majorOutage / 100;
    if (impact === "partial_outage") return weights.partialOutage / 100;
    if (impact === "degraded_performance") return weights.degraded / 100;
    return 0;
  };
}

/**
 * Time any component was down: every component's outages (always in full) and
 * status-report impacts (by `weights`) on one timeline, the worst weight per
 * slice counted once.
 */
export function combinedDowntimeMs(
  components: { events: Event[]; reportsOnly: boolean }[],
  window: UptimeWindow,
  weights: ImpactWeights,
): number {
  const impactWeight = policyImpactWeight(weights);
  return mergedDowntimeMs(
    components.flatMap((c) =>
      downtimeIntervals(c.events, window, c.reportsOnly, impactWeight),
    ),
  );
}

export type SlaMonth = {
  /** floored to three decimals, for display only */
  percentage: number;
  downtimeMs: number;
  totalMs: number;
  met: boolean;
};

/** `target` in thousandths of a percent; judged on the unrounded ratio. */
export function slaMonth(
  downtimeMs: number,
  totalMs: number,
  target: number,
): SlaMonth | null {
  if (totalMs <= 0) return null;
  const down = Math.min(Math.max(0, downtimeMs), totalMs);
  const ratio = (totalMs - down) / totalMs;
  return {
    percentage: floorPct(ratio),
    downtimeMs: down,
    totalMs,
    met: ratio * 100_000 + 1e-8 >= target,
  };
}
