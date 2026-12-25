import { notificationTargetSchema } from "@openstatus/escalation";
import { defineKind } from "@openstatus/outbox/kind";
import { z } from "zod";

// Edge-safe outbox kinds shared between enqueue sites (packages/services) and
// delivery handlers (apps/workflows). Keep imports Edge-compatible.

export const ESCALATION_STEP_DEADLINE_SECONDS = 600;
export const ESCALATION_DELIVERY_DEADLINE_SECONDS = 300;
export const ESCALATION_STALE_RUN_GRACE_SECONDS = 120;

const escalationStepPayloadSchema = z.object({
  runId: z.number().int(),
  expectedStepSeq: z.number().int().nonnegative(),
});
export type EscalationStepPayload = z.infer<typeof escalationStepPayloadSchema>;

const escalationDeliveryPayloadSchema = z.object({
  runId: z.number().int(),
  workspaceId: z.number().int(),
  stepSeq: z.number().int().nonnegative(),
  intentIndex: z.number().int().nonnegative(),
  nodeId: z.string(),
  targetIndex: z.number().int().nonnegative(),
  target: notificationTargetSchema,
  urgency: z.enum(["high", "low"]),
  title: z.string(),
  summary: z.string().nullable(),
  message: z.string(),
  severity: z.string(),
  pathName: z.string(),
  stepLabel: z.string().nullable(),
  triggeredAt: z.string(),
});
export type EscalationDeliveryPayload = z.infer<
  typeof escalationDeliveryPayloadSchema
>;

export const escalationStep = defineKind({
  kind: "escalation.step",
  lane: "escalations",
  payload: escalationStepPayloadSchema,
  deadlineSeconds: ESCALATION_STEP_DEADLINE_SECONDS,
  retentionDays: 30,
});

export const escalationDelivery = defineKind({
  kind: "escalation.delivery",
  lane: "escalation_deliveries",
  payload: escalationDeliveryPayloadSchema,
  deadlineSeconds: ESCALATION_DELIVERY_DEADLINE_SECONDS,
  retentionDays: 30,
});

export function escalationRunSubjectKey(runId: number): string {
  return `escalation_run:${runId}`;
}

export function escalationStepDedupKey(runId: number, stepSeq: number): string {
  return `escalation_step:${runId}:${stepSeq}`;
}

export function escalationDeliveryDedupKey(
  runId: number,
  stepSeq: number,
  intentIndex: number,
  targetIndex: number,
): string {
  return `escalation_delivery:${runId}:${stepSeq}:${intentIndex}:${targetIndex}`;
}
