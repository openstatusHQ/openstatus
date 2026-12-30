import {
  alertSourceDecode,
  alertSourceMappingSchema,
  alertSourceStatus,
  alertSourceVerifySchema,
} from "@openstatus/db/src/schema";
import { z } from "zod";

const id = z.number().int().positive();
const name = z.string().trim().min(1).max(256);
const signingSecret = z.string().trim().min(8).max(256);

const AlertEventIdInput = z.object({ id });
type AlertEventIdInput = z.infer<typeof AlertEventIdInput>;

export const GetAlertEventInput = AlertEventIdInput;
export type GetAlertEventInput = AlertEventIdInput;

export const ReplayAlertEventInput = AlertEventIdInput;
export type ReplayAlertEventInput = AlertEventIdInput;

export const ListAlertEventsInput = z.object({ sourceId: id });
export type ListAlertEventsInput = z.infer<typeof ListAlertEventsInput>;

export const ListAlertsInput = z
  .object({
    sourceId: id.optional(),
    limit: z.number().int().min(1).max(100).optional(),
  })
  .optional();
export type ListAlertsInput = z.infer<typeof ListAlertsInput>;

export const PreviewAlertSourceMappingInput = z.object({
  mapping: alertSourceMappingSchema,
  decode: z.enum(alertSourceDecode),
  sample: z.object({
    headers: z.record(z.string(), z.string()).default({}),
    body: z.string().max(256 * 1024),
  }),
});
export type PreviewAlertSourceMappingInput = z.input<
  typeof PreviewAlertSourceMappingInput
>;

const AlertSourceIdInput = z.object({ id });
type AlertSourceIdInput = z.infer<typeof AlertSourceIdInput>;

export const GetAlertSourceInput = AlertSourceIdInput;
export type GetAlertSourceInput = AlertSourceIdInput;

export const DeleteAlertSourceInput = AlertSourceIdInput;
export type DeleteAlertSourceInput = AlertSourceIdInput;

export const RotateAlertSourceTokenInput = AlertSourceIdInput;
export type RotateAlertSourceTokenInput = AlertSourceIdInput;

export const CreateAlertSourceInput = z.object({
  name,
  /** A preset kind; fixed once created. */
  kind: z.string(),
});
export type CreateAlertSourceInput = z.input<typeof CreateAlertSourceInput>;

/** Omitted fields stay as they are; `mapping: null` goes back to the preset. */
export const UpdateAlertSourceInput = z.object({
  id,
  name: name.optional(),
  status: z.enum(alertSourceStatus).optional(),
  verify: alertSourceVerifySchema.optional(),
  signingSecret: signingSecret.optional(),
  mapping: alertSourceMappingSchema.nullable().optional(),
  /** `webhook` sources only. */
  decode: z.enum(alertSourceDecode).optional(),
});
export type UpdateAlertSourceInput = z.input<typeof UpdateAlertSourceInput>;
