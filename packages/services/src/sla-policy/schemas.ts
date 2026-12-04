import {
  monitorPolicyConfigurationSchema,
  pagePolicyConfigurationSchema,
  slaTargetSchema,
} from "@openstatus/db/src/schema/sla_policies/validation";
import { z } from "zod";

const base = {
  name: z.string().trim().min(1).max(256),
  target: slaTargetSchema,
  isDefault: z.boolean().default(false),
};

export const CreateSlaPolicyInput = z.discriminatedUnion("type", [
  z.object({
    ...base,
    type: z.literal("page"),
    configuration: pagePolicyConfigurationSchema.optional(),
  }),
  z.object({
    ...base,
    type: z.literal("monitor"),
    configuration: monitorPolicyConfigurationSchema.optional(),
  }),
]);
export type CreateSlaPolicyInput = z.input<typeof CreateSlaPolicyInput>;

/** `type` is fixed at creation; `configuration` is checked against it. */
export const UpdateSlaPolicyInput = z.object({
  id: z.number().int(),
  name: base.name.optional(),
  target: slaTargetSchema.optional(),
  isDefault: z.boolean().optional(),
  configuration: z.record(z.string(), z.unknown()).optional(),
});
export type UpdateSlaPolicyInput = z.infer<typeof UpdateSlaPolicyInput>;

export const GetSlaPolicyInput = z.object({ id: z.number().int() });
export type GetSlaPolicyInput = z.infer<typeof GetSlaPolicyInput>;

export const DeleteSlaPolicyInput = z.object({ id: z.number().int() });
export type DeleteSlaPolicyInput = z.infer<typeof DeleteSlaPolicyInput>;
