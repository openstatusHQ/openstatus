import { escalationRun, escalationRunEvent } from "@openstatus/db/src/schema";
import { createInitialState } from "@openstatus/escalation";
import { enqueue } from "@openstatus/outbox";

import { emitAudit } from "../audit";
import { requireScope } from "../auth";
import { type ServiceContext, withTransaction } from "../context";
import { PreconditionFailedError } from "../errors";
import { requireFeature } from "../features";
import type { EscalationRun } from "../types";
import {
  findEscalationRunByIdempotencyKey,
  getEscalationPathInWorkspace,
  isUniqueConstraintError,
} from "./internal";
import {
  escalationRunSubjectKey,
  escalationStep,
  escalationStepDedupKey,
} from "./kinds";
import {
  type TriggerEscalationInput,
  triggerEscalationInputSchema,
} from "./schemas";

export type TriggerEscalationResult = {
  run: EscalationRun;
  deduped: boolean;
};

export async function triggerEscalation(args: {
  ctx: ServiceContext;
  input: TriggerEscalationInput;
}): Promise<TriggerEscalationResult> {
  const { ctx } = args;
  requireScope(ctx, "incidents:write");
  requireFeature(ctx, "oncall");

  const parsed = triggerEscalationInputSchema.parse(args.input);
  const now = new Date();
  const triggeredAt = parsed.triggeredAt ?? now.toISOString();

  return withTransaction(ctx, async (tx) => {
    const path = await getEscalationPathInWorkspace(
      tx,
      ctx.workspace.id,
      parsed.pathId,
    );
    if (!path.enabled) {
      throw new PreconditionFailedError(
        `Escalation path ${path.id} is disabled`,
      );
    }

    if (parsed.idempotencyKey) {
      const existing = await findEscalationRunByIdempotencyKey(
        tx,
        ctx.workspace.id,
        parsed.idempotencyKey,
      );
      if (existing) {
        return { run: existing, deduped: true };
      }
    }

    const triggerPayload: Record<string, unknown> = {
      title: parsed.title,
      summary: parsed.summary ?? null,
      severity: parsed.severity,
      attributes: parsed.attributes ?? {},
      triggeredAt,
    };

    let created: EscalationRun | undefined;
    try {
      created = await tx
        .insert(escalationRun)
        .values({
          workspaceId: ctx.workspace.id,
          pathId: path.id,
          pathVersion: path.version,
          definitionSnapshot: path.definition,
          idempotencyKey: parsed.idempotencyKey ?? null,
          title: parsed.title,
          summary: parsed.summary ?? null,
          severity: parsed.severity,
          triggerPayload,
          liveAttributes: {},
          status: "running",
          state: createInitialState(),
          stepSeq: 0,
          nextStepAt: now,
          createdAt: now,
          updatedAt: now,
        })
        .returning()
        .get();
    } catch (err) {
      if (parsed.idempotencyKey && isUniqueConstraintError(err)) {
        const raced = await findEscalationRunByIdempotencyKey(
          tx,
          ctx.workspace.id,
          parsed.idempotencyKey,
        );
        if (raced) {
          return { run: raced, deduped: true };
        }
      }
      throw err;
    }

    if (!created) {
      throw new Error("Failed to insert escalation run");
    }

    await tx.insert(escalationRunEvent).values({
      runId: created.id,
      workspaceId: ctx.workspace.id,
      stepSeq: null,
      nodeId: null,
      type: "triggered",
      summary: `Triggered escalation path "${path.name}" (${parsed.severity})`,
      metadata: {
        pathId: path.id,
        pathVersion: path.version,
        severity: parsed.severity,
        ...(parsed.idempotencyKey
          ? { idempotencyKey: parsed.idempotencyKey }
          : {}),
      },
      createdAt: now,
    });

    const subjectKey = escalationRunSubjectKey(created.id);
    await enqueue(tx, escalationStep, {
      dedupKey: escalationStepDedupKey(created.id, 0),
      subjectKey,
      orderingKey: subjectKey,
      workspaceId: ctx.workspace.id,
      delaySeconds: 0,
      payload: {
        runId: created.id,
        expectedStepSeq: 0,
      },
    });

    await emitAudit(tx, ctx, {
      action: "escalation_run.create",
      entityType: "escalation_run",
      entityId: created.id,
      after: created,
    });

    return { run: created, deduped: false };
  });
}
