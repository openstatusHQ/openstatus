import { and, eq, inArray } from "@openstatus/db";
import { escalationRunStatus, notification } from "@openstatus/db/src/schema";
import {
  type EscalationPathDefinition,
  type EscalationStep,
  NODE_ID_REGEX,
  assertNever,
  escalationPathDefinitionSchema,
} from "@openstatus/escalation";
import { z } from "zod";

import type { Actor, DB } from "../context";
import { ValidationError } from "../errors";

export const createEscalationPathInputSchema = z.object({
  name: z.string().trim().min(1).max(256),
  slug: z
    .string()
    .trim()
    .regex(
      NODE_ID_REGEX,
      "Slug must match /^[a-z0-9][a-z0-9_-]{0,63}$/ (lowercase slug, max 64 chars)",
    ),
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
  slug: z.string().trim().regex(NODE_ID_REGEX).optional(),
  description: z.string().max(2000).nullable().optional(),
  enabled: z.boolean().optional(),
  definition: escalationPathDefinitionSchema.optional(),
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
    triggeredAt: z.string(),
  }),
  startAt: z.string(),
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
  triggeredAt: z.string().optional(),
});
export type TriggerEscalationInput = z.infer<
  typeof triggerEscalationInputSchema
>;

export const transitionEscalationRunInputSchema = z.object({
  runId: z.number().int().positive(),
  note: z.string().max(2000).optional(),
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
    limit: z.number().int().min(1).max(200).optional(),
  })
  .optional();

export const listEscalationRunEventsInputSchema = z.object({
  runId: z.number().int().positive(),
});

export function extractChannelNotificationIds(
  definition: EscalationPathDefinition,
): number[] {
  const ids = new Set<number>();
  const walk = (steps: readonly EscalationStep[]): void => {
    for (const step of steps) {
      switch (step.type) {
        case "notify":
          for (const target of step.targets) {
            if (target.type === "channel") {
              ids.add(target.notificationId);
            }
          }
          break;
        case "branch":
          for (const branchCase of step.cases) {
            walk(branchCase.then);
          }
          if (step.else) walk(step.else);
          break;
        case "repeat":
          walk(step.steps);
          break;
        case "wait":
        case "wait_until":
        case "end":
          break;
        default:
          assertNever(step, "Unknown escalation step type");
      }
    }
  };
  walk(definition.steps);
  return [...ids];
}

export async function assertNotificationsInWorkspace(
  db: DB,
  workspaceId: number,
  notificationIds: readonly number[],
): Promise<void> {
  if (notificationIds.length === 0) return;
  const uniqueIds = [...new Set(notificationIds)];
  const rows = await db
    .select({ id: notification.id })
    .from(notification)
    .where(
      and(
        eq(notification.workspaceId, workspaceId),
        inArray(notification.id, uniqueIds),
      ),
    )
    .all();
  const found = new Set(rows.map((r) => r.id));
  const missing = uniqueIds.filter((id) => !found.has(id));
  if (missing.length > 0) {
    throw new ValidationError(
      `Notification channel(s) not found in workspace: ${missing.join(", ")}`,
    );
  }
}

export function actorUserId(actor: Actor): number | null {
  switch (actor.type) {
    case "user":
    case "slack":
      return actor.userId;
    case "apiKey":
    case "mcp":
      return actor.userId ?? null;
    case "system":
    case "webhook":
    case "subscriber":
      return null;
  }
}

export function isUniqueConstraintError(err: unknown): boolean {
  let current: unknown = err;
  for (let depth = 0; depth < 8; depth += 1) {
    if (!current || typeof current !== "object") return false;
    const msg = "message" in current ? String(current.message) : "";
    if (msg.includes("UNIQUE constraint failed")) return true;
    if (!("cause" in current) || current.cause === current) return false;
    current = current.cause;
  }
  return false;
}
