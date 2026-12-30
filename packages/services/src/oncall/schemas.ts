import { escalationRunStatus } from "@openstatus/db/src/schema/escalations/constants";
import { deviceConfigurationSchema } from "@openstatus/db/src/schema/oncall/validation";
import { z } from "zod";

const installationIdSchema = z.string().trim().min(1).max(256);

export const registerDeviceInputSchema = z.object({
  installationId: installationIdSchema,
  expoPushToken: z.string().trim().min(1).max(512).nullable().optional(),
  configuration: deviceConfigurationSchema,
});
export type RegisterDeviceInput = z.infer<typeof registerDeviceInputSchema>;

export const reportDeviceStateInputSchema = z.object({
  installationId: installationIdSchema,
  configuration: deviceConfigurationSchema,
});
export type ReportDeviceStateInput = z.infer<
  typeof reportDeviceStateInputSchema
>;

export const unregisterDeviceInputSchema = z.object({
  installationId: installationIdSchema,
});
export type UnregisterDeviceInput = z.infer<typeof unregisterDeviceInputSchema>;

export const sendTestPushInputSchema = z.object({
  installationId: installationIdSchema,
});
export type SendTestPushInput = z.infer<typeof sendTestPushInputSchema>;

export const acknowledgeTestPushInputSchema = z.object({
  installationId: installationIdSchema,
  testNonce: z.string().trim().min(1).max(256),
});
export type AcknowledgeTestPushInput = z.infer<
  typeof acknowledgeTestPushInputSchema
>;

/**
 * Mobile page-list input. `pagedMe` is a boolean, never a user id: the
 * router forces the grant's user id server-side.
 */
export const listPagesInputSchema = z
  .object({
    pathId: z.number().int().positive().optional(),
    status: z.enum(escalationRunStatus).optional(),
    pagedMe: z.boolean().optional(),
    cursor: z
      .object({
        open: z.boolean(),
        id: z.number().int().positive(),
      })
      .optional(),
    limit: z.number().int().min(1).max(200).optional(),
  })
  .optional();
export type ListPagesInput = z.infer<typeof listPagesInputSchema>;

export const getOnCallMobileSessionInputSchema = z.object({
  appVersion: z.string().trim().min(1).max(32),
});
export type GetOnCallMobileSessionInput = z.infer<
  typeof getOnCallMobileSessionInputSchema
>;
