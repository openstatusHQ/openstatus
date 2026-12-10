export const policyTypes = ["page-sla", "monitor-sla"] as const;
export type PolicyType = (typeof policyTypes)[number];
