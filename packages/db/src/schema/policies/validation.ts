import { z } from "zod";

// nothing beyond the target yet; each type keeps its own shape for what comes next
export const pagePolicyConfigurationSchema = z.object({});
export const monitorPolicyConfigurationSchema = z.object({});

/** Thousandths of a percent: 99500 is 99.5%. */
export const slaTargetSchema = z.number().int().min(1).max(100_000);
