import {
  pageComponentImpactSchema,
  statusReportStatusSchema,
} from "@openstatus/db/src/schema";
import { z } from "zod";

export { statusReportStatusSchema };
export type StatusReportStatus = z.infer<typeof statusReportStatusSchema>;

export const componentImpactsSchema = z
  .array(
    z.object({
      pageComponentId: z.number().int(),
      impact: pageComponentImpactSchema,
    }),
  )
  .refine(
    (impacts) =>
      new Set(impacts.map((i) => i.pageComponentId)).size === impacts.length,
    { message: "Duplicate pageComponentId in componentImpacts." },
  );
export type ComponentImpacts = z.infer<typeof componentImpactsSchema>;

/** Periods supported by the status-report list filter — matches tRPC today. */
export const statusReportListPeriods = ["1d", "7d", "14d"] as const;
export type StatusReportListPeriod = (typeof statusReportListPeriods)[number];
export const statusReportListPeriodSchema = z.enum(statusReportListPeriods);

export const CreateStatusReportInput = z.object({
  title: z.string().trim().min(1).max(256),
  status: statusReportStatusSchema,
  message: z.string(),
  date: z.coerce.date(),
  pageId: z.number().int(),
  pageComponentIds: z.array(z.number().int()).default([]),
  /** Per-component impact set by the initial update. Absent ⇒ legacy report. */
  componentImpacts: componentImpactsSchema.optional(),
  /** Incident this report communicates; linked in the same transaction. */
  incidentId: z.number().int().optional(),
  /**
   * Notify page subscribers of this update. Written to the outbox in the same
   * transaction while the `subscriber-outbox` flag is on; ignored otherwise.
   */
  notify: z.boolean().optional(),
});
export type CreateStatusReportInput = z.infer<typeof CreateStatusReportInput>;

export const UpdateStatusReportInput = z.object({
  id: z.number().int(),
  title: z.string().trim().min(1).max(256).optional(),
  status: statusReportStatusSchema.optional(),
  /** When provided, replaces the full association set (empty array clears). */
  pageComponentIds: z.array(z.number().int()).optional(),
});
export type UpdateStatusReportInput = z.infer<typeof UpdateStatusReportInput>;

export const AddStatusReportUpdateInput = z.object({
  statusReportId: z.number().int(),
  status: statusReportStatusSchema,
  message: z.string(),
  date: z.coerce.date().optional(),
  /**
   * Impact changes this update sets. Omitted components keep their prior
   * impact; naming a component not yet on the report adds it to the report.
   */
  componentImpacts: componentImpactsSchema.optional(),
  /**
   * Notify page subscribers of this update. Written to the outbox in the same
   * transaction while the `subscriber-outbox` flag is on; ignored otherwise.
   */
  notify: z.boolean().optional(),
});
export type AddStatusReportUpdateInput = z.infer<
  typeof AddStatusReportUpdateInput
>;

export const UpdateStatusReportUpdateInput = z.object({
  id: z.number().int(),
  status: statusReportStatusSchema.optional(),
  message: z.string().optional(),
  date: z.coerce.date().optional(),
  /** When provided, replaces the update's full impact-row set; omitted ⇒ untouched. */
  componentImpacts: componentImpactsSchema.optional(),
});
export type UpdateStatusReportUpdateInput = z.infer<
  typeof UpdateStatusReportUpdateInput
>;

export const ResolveStatusReportInput = z.object({
  statusReportId: z.number().int(),
  message: z.string(),
  date: z.coerce.date().optional(),
  /**
   * Notify page subscribers of this update. Written to the outbox in the same
   * transaction while the `subscriber-outbox` flag is on; ignored otherwise.
   */
  notify: z.boolean().optional(),
});
export type ResolveStatusReportInput = z.infer<typeof ResolveStatusReportInput>;

export const DeleteStatusReportInput = z.object({
  id: z.number().int(),
});
export type DeleteStatusReportInput = z.infer<typeof DeleteStatusReportInput>;

export const DeleteStatusReportUpdateInput = z.object({
  id: z.number().int(),
});
export type DeleteStatusReportUpdateInput = z.infer<
  typeof DeleteStatusReportUpdateInput
>;

export const GetStatusReportInput = z.object({
  id: z.number().int(),
});
export type GetStatusReportInput = z.infer<typeof GetStatusReportInput>;

// `limit` is intentionally unbounded at the schema level: API-style callers
// (Connect) should cap in their adapter (external API boundary); dashboard
// callers need the full set today and don't paginate. A huge sentinel lets
// tRPC pass "effectively unlimited" without changing the surface.
export const ListStatusReportsInput = z.object({
  limit: z.number().int().min(1).default(50),
  offset: z.number().int().min(0).default(0),
  statuses: z.array(statusReportStatusSchema).default([]),
  pageId: z.number().int().optional(),
  period: statusReportListPeriodSchema.optional(),
  order: z.enum(["asc", "desc"]).default("desc"),
});
export type ListStatusReportsInput = z.infer<typeof ListStatusReportsInput>;

export const NotifyStatusReportInput = z.object({
  statusReportUpdateId: z.number().int(),
});
export type NotifyStatusReportInput = z.infer<typeof NotifyStatusReportInput>;
