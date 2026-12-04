export const slaPolicyTypes = ["page", "monitor"] as const;
export type SlaPolicyType = (typeof slaPolicyTypes)[number];

/** Percent of a status-report impact's time counted as downtime; today's global weights. */
export const DEFAULT_IMPACT_WEIGHTS = {
  degraded: 0,
  partialOutage: 50,
  majorOutage: 100,
} as const;
