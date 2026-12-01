import type { SlaPolicyType } from "@openstatus/db/src/schema/sla_policies/constants";

/** Targets are stored in thousandths of a percent: 99500 is "99.5%". */
export function formatSlaTarget(target: number) {
  return `${target / 1000}%`;
}

export const slaPolicyTypeLabels: Record<SlaPolicyType, string> = {
  page: "Status page",
  monitor: "Monitor",
};

export const slaPolicyTypeDescriptions: Record<SlaPolicyType, string> = {
  page: "Judges the time any component of the page was down.",
  monitor: "Judges the outage time of a single monitor.",
};
