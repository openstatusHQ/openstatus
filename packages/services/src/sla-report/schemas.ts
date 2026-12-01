import { slaPolicyTypes } from "@openstatus/db/src/schema/sla_policies/constants";
import { slaReportPeriodSchema } from "@openstatus/db/src/schema/sla_reports/validation";
import { z } from "zod";

const subject = {
  // reports exist for pages only, until the monitor report is built
  type: z.enum(slaPolicyTypes),
  entityId: z.number().int(),
};
const notes = z.string().trim().max(20_000);

export const ListSlaReportsInput = z.object(subject);
export type ListSlaReportsInput = z.infer<typeof ListSlaReportsInput>;

export const GetSlaReportInput = z.object({
  ...subject,
  period: slaReportPeriodSchema,
});
export type GetSlaReportInput = z.infer<typeof GetSlaReportInput>;

/** Starts the period's draft. After a publication, the draft of the next version. */
export const CreateSlaReportInput = z.object({
  ...subject,
  period: slaReportPeriodSchema,
  /** left out, a new version starts from the published notes */
  notes: notes.optional(),
});
export type CreateSlaReportInput = z.infer<typeof CreateSlaReportInput>;

export const UpdateSlaReportInput = z.object({
  id: z.number().int(),
  notes,
});
export type UpdateSlaReportInput = z.infer<typeof UpdateSlaReportInput>;

export const DeleteSlaReportInput = z.object({ id: z.number().int() });
export type DeleteSlaReportInput = z.infer<typeof DeleteSlaReportInput>;

export const PublishSlaReportInput = z.object({
  id: z.number().int(),
  /** workspace members the report is mailed to */
  recipientUserIds: z.array(z.number().int()).max(50),
});
export type PublishSlaReportInput = z.infer<typeof PublishSlaReportInput>;
