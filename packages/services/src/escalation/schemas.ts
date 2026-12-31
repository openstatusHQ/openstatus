import { escalationRunStatus } from "@openstatus/db/src/schema";
import { escalationPathDefinitionSchema } from "@openstatus/escalation";
import { z } from "zod";

const isoTimestampSchema = z
  .string()
  .refine(
    (value) => !Number.isNaN(Date.parse(value)),
    "Must be a valid ISO-8601 timestamp",
  );

export const createEscalationPathInputSchema = z.object({
  name: z.string().trim().min(1).max(256),
  description: z.string().max(2000).nullable().optional(),
  enabled: z.boolean().optional(),
  definition: escalationPathDefinitionSchema,
});
export type CreateEscalationPathInput = z.infer<
  typeof createEscalationPathInputSchema
>;

export const updateEscalationPathInputSchema = z.object({
  id: z.number().int().positive(),
  name: z.string().trim().min(1).max(256).optional(),
  description: z.string().max(2000).nullable().optional(),
  enabled: z.boolean().optional(),
  definition: escalationPathDefinitionSchema.optional(),
  /** The version the definition was edited from: a newer one is a conflict. */
  version: z.number().int().positive().optional(),
});
export type UpdateEscalationPathInput = z.infer<
  typeof updateEscalationPathInputSchema
>;

export const getEscalationPathInputSchema = z.object({
  id: z.number().int().positive(),
});

export const deleteEscalationPathInputSchema = z.object({
  id: z.number().int().positive(),
});

export const listEscalationPathsInputSchema = z
  .object({
    enabled: z.boolean().optional(),
  })
  .optional();

export const simulationScenarioSchema = z.object({
  trigger: z.object({
    title: z.string().min(1).max(512),
    summary: z.string().nullable().optional(),
    severity: z.string().min(1).max(64),
    attributes: z.record(z.string(), z.unknown()).default({}),
    triggeredAt: isoTimestampSchema,
  }),
  startAt: isoTimestampSchema,
  acknowledgeAtSeconds: z.number().nonnegative().optional(),
  resolveAtSeconds: z.number().nonnegative().optional(),
  liveStateChanges: z
    .array(
      z.object({
        atSeconds: z.number().nonnegative(),
        severity: z.string().min(1).max(64).optional(),
        liveAttributes: z.record(z.string(), z.unknown()).optional(),
      }),
    )
    .optional(),
  scheduleResponses: z
    .record(
      z.string(),
      z.object({
        onCallUserIds: z.array(z.number().int()),
        hasOverride: z.boolean(),
      }),
    )
    .optional(),
  maxVirtualSeconds: z.number().positive().optional(),
});

export const dryRunEscalationPathInputSchema = z
  .object({
    pathId: z.number().int().positive().optional(),
    definition: escalationPathDefinitionSchema.optional(),
    scenario: simulationScenarioSchema,
  })
  .refine(
    (data) => (data.pathId !== undefined) !== (data.definition !== undefined),
    "Provide either pathId or definition (not both)",
  );
export type DryRunEscalationPathInput = z.infer<
  typeof dryRunEscalationPathInputSchema
>;

export const triggerEscalationInputSchema = z.object({
  pathId: z.number().int().positive(),
  idempotencyKey: z.string().min(1).max(256).optional(),
  title: z.string().trim().min(1).max(512),
  summary: z.string().max(4000).nullable().optional(),
  severity: z.string().trim().min(1).max(64),
  attributes: z.record(z.string(), z.unknown()).optional(),
  triggeredAt: isoTimestampSchema.optional(),
});
export type TriggerEscalationInput = z.infer<
  typeof triggerEscalationInputSchema
>;

export const transitionEscalationRunInputSchema = z.object({
  runId: z.number().int().positive(),
  note: z.string().max(2000).optional(),
  surface: z
    .enum(["dashboard", "api", "mobile_notification", "mobile_app"])
    .optional(),
});
export type TransitionEscalationRunInput = z.infer<
  typeof transitionEscalationRunInputSchema
>;

export const updateEscalationRunLiveStateInputSchema = z.object({
  runId: z.number().int().positive(),
  severity: z.string().trim().min(1).max(64).optional(),
  liveAttributes: z.record(z.string(), z.unknown()).optional(),
  note: z.string().max(2000).optional(),
});
export type UpdateEscalationRunLiveStateInput = z.infer<
  typeof updateEscalationRunLiveStateInputSchema
>;

export const getEscalationRunInputSchema = z.object({
  runId: z.number().int().positive(),
});

export const listEscalationRunsInputSchema = z
  .object({
    pathId: z.number().int().positive().optional(),
    status: z.enum(escalationRunStatus).optional(),
    pagedUserId: z.number().int().positive().optional(),
    cursor: z
      .object({
        open: z.boolean(),
        id: z.number().int().positive(),
        /**
         * Run ids already returned to the caller. A run whose open state
         * flips between pages moves across the seek boundary, so it is
         * excluded by id instead of trusting the ordering to be stable.
         */
        seen: z.array(z.number().int().positive()).max(500).optional(),
      })
      .optional(),
    limit: z.number().int().min(1).max(200).optional(),
  })
  .optional();
export type ListEscalationRunsInput = z.infer<
  typeof listEscalationRunsInputSchema
>;

export const listEscalationRunEventsInputSchema = z.object({
  runId: z.number().int().positive(),
});
