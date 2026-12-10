import {
  monitorPolicyConfigurationSchema,
  pagePolicyConfigurationSchema,
  slaTargetSchema,
} from "@openstatus/db/src/schema/policies/validation";
import { z } from "zod";

const base = {
  name: z.string().trim().min(1).max(256),
  target: slaTargetSchema,
  isDefault: z.boolean().default(false),
};

export const CreatePolicyInput = z.discriminatedUnion("type", [
  z.object({
    ...base,
    type: z.literal("page-sla"),
    configuration: pagePolicyConfigurationSchema.optional(),
  }),
  z.object({
    ...base,
    type: z.literal("monitor-sla"),
    configuration: monitorPolicyConfigurationSchema.optional(),
  }),
]);
export type CreatePolicyInput = z.input<typeof CreatePolicyInput>;

/** `type` is fixed at creation; `configuration` is checked against it. */
export const UpdatePolicyInput = z.object({
  id: z.number().int(),
  name: base.name.optional(),
  target: slaTargetSchema.optional(),
  isDefault: z.boolean().optional(),
  configuration: z.record(z.string(), z.unknown()).optional(),
});
export type UpdatePolicyInput = z.infer<typeof UpdatePolicyInput>;

export const GetPolicyInput = z.object({ id: z.number().int() });
export type GetPolicyInput = z.infer<typeof GetPolicyInput>;

export const DeletePolicyInput = z.object({ id: z.number().int() });
export type DeletePolicyInput = z.infer<typeof DeletePolicyInput>;
