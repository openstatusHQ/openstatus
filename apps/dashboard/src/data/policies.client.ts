import type { PolicyType } from "@openstatus/db/src/schema/policies/constants";

/** Targets are stored in thousandths of a percent: 99500 is "99.5%". */
export function formatSlaTarget(target: number) {
  return `${target / 1000}%`;
}

/** A displayed percentage against a target in thousandths of a percent. */
export function meetsSlaTarget(percentage: number, target: number) {
  return Math.round(percentage * 1000) >= target;
}

export const policyTypeLabels: Record<PolicyType, string> = {
  "page-sla": "Status page SLA",
  "monitor-sla": "Monitor SLA",
};

export const policyTypeDescriptions: Record<PolicyType, string> = {
  "page-sla": "Judges every component of the page, month by month.",
  "monitor-sla": "Judges the outage time of a single monitor.",
};
