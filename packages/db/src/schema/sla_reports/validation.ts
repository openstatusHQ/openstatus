import { z } from "zod";

import { impactWeightsSchema } from "../sla_policies/validation";

/** A calendar month, "2026-11". Quarters ("2026-Q4") come with a policy period. */
export const slaReportPeriodSchema = z
  .string()
  .regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Expected a month like 2026-11.");

const span = { from: z.coerce.date(), to: z.coerce.date() };

const shared = {
  /** 1 for the first publication of the period, then 2, ... */
  version: z.number().int().min(1),
  /** the page title or monitor name at publish time */
  entity: z.object({ name: z.string() }),
  /** the workspace members it was mailed to */
  sentTo: z.array(z.object({ userId: z.number().int(), email: z.string() })),
  policy: z.object({
    id: z.number().int(),
    name: z.string(),
    /** thousandths of a percent */
    target: z.number().int(),
  }),
  measure: z.literal("outages"),
  timeZone: z.string(),
  ...span,
  /** floored to three decimals */
  availability: z.number(),
  downtimeMs: z.number(),
  totalMs: z.number(),
  met: z.boolean(),
  windows: z.array(
    z.object({
      title: z.string(),
      mode: z.string(),
      createdAt: z.coerce.date(),
      ...span,
    }),
  ),
};

export const slaReportSnapshotSchema = z.discriminatedUnion("type", [
  z.object({
    ...shared,
    type: z.literal("page"),
    impactWeights: impactWeightsSchema,
    /** counted downtime, clipped to the period; `weight` is the share counted */
    outages: z.array(
      z.object({ component: z.string(), weight: z.number(), ...span }),
    ),
    excused: z.array(
      z.object({
        component: z.string(),
        reason: z.string().nullable(),
        ...span,
      }),
    ),
    /** maintenances announced on the page; `createdAt` is when it was announced */
    maintenances: z.array(
      z.object({ title: z.string(), createdAt: z.coerce.date(), ...span }),
    ),
  }),
  z.object({
    ...shared,
    type: z.literal("monitor"),
    outages: z.array(z.object(span)),
    excused: z.array(z.object({ reason: z.string().nullable(), ...span })),
  }),
]);
export type SlaReportSnapshot = z.infer<typeof slaReportSnapshotSchema>;
/** As stored: dates are ISO strings in the JSON column. */
export type SlaReportSnapshotInput = z.input<typeof slaReportSnapshotSchema>;
