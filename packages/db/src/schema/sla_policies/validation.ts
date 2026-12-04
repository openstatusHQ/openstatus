import { z } from "zod";

import { DEFAULT_IMPACT_WEIGHTS } from "./constants";

const weight = z.number().int().min(0).max(100);

export const impactWeightsSchema = z.object({
  degraded: weight.default(DEFAULT_IMPACT_WEIGHTS.degraded),
  partialOutage: weight.default(DEFAULT_IMPACT_WEIGHTS.partialOutage),
  majorOutage: weight.default(DEFAULT_IMPACT_WEIGHTS.majorOutage),
});
export type ImpactWeights = z.infer<typeof impactWeightsSchema>;

export const pagePolicyConfigurationSchema = z.object({
  impactWeights: impactWeightsSchema.default(DEFAULT_IMPACT_WEIGHTS),
});
export const monitorPolicyConfigurationSchema = z.object({});

/** Thousandths of a percent: 99500 is 99.5%. */
export const slaTargetSchema = z.number().int().min(1).max(100_000);

/** The type-specific part of a policy, stored as `configuration`. */
export const slaPolicyTermsSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("page"),
    configuration: pagePolicyConfigurationSchema.default({
      impactWeights: DEFAULT_IMPACT_WEIGHTS,
    }),
  }),
  z.object({
    type: z.literal("monitor"),
    configuration: monitorPolicyConfigurationSchema.default({}),
  }),
]);
export type SlaPolicyTerms = z.infer<typeof slaPolicyTermsSchema>;
