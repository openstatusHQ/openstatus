import {
  type SimulationResult,
  normalizeEscalationPath,
  simulateEscalationPath,
  validateEscalationPath,
} from "@openstatus/escalation";

import { requireScope } from "../auth";
import { type ServiceContext, getReadDb } from "../context";
import { ValidationError } from "../errors";
import { requireFeature } from "../features";
import {
  formatValidationErrors,
  getEscalationPathInWorkspace,
} from "./internal";
import {
  type DryRunEscalationPathInput,
  dryRunEscalationPathInputSchema,
} from "./schemas";

export async function dryRunEscalationPath(args: {
  ctx: ServiceContext;
  input: DryRunEscalationPathInput;
}): Promise<SimulationResult> {
  const { ctx } = args;
  requireScope(ctx, "incidents:read");
  requireFeature(ctx, "oncall");

  const parsed = dryRunEscalationPathInputSchema.parse(args.input);
  const db = getReadDb(ctx);

  let definition = parsed.definition;
  if (parsed.pathId !== undefined) {
    const row = await getEscalationPathInWorkspace(
      db,
      ctx.workspace.id,
      parsed.pathId,
    );
    definition = row.definition;
  }

  if (!definition) {
    throw new ValidationError("Missing escalation path definition");
  }

  const normalized = normalizeEscalationPath(definition);
  const validation = validateEscalationPath(normalized);
  if (!validation.valid) {
    throw new ValidationError(
      `Invalid escalation path: ${formatValidationErrors(validation.errors)}`,
      validation.errors,
    );
  }

  const scheduleResponses: Record<
    number,
    { onCallUserIds: number[]; hasOverride: boolean }
  > = {};
  if (parsed.scenario.scheduleResponses) {
    for (const [id, resp] of Object.entries(
      parsed.scenario.scheduleResponses,
    )) {
      scheduleResponses[Number(id)] = resp;
    }
  }

  return simulateEscalationPath(normalized, {
    trigger: parsed.scenario.trigger,
    startAt: parsed.scenario.startAt,
    ...(parsed.scenario.acknowledgeAtSeconds !== undefined
      ? { acknowledgeAtSeconds: parsed.scenario.acknowledgeAtSeconds }
      : {}),
    ...(parsed.scenario.resolveAtSeconds !== undefined
      ? { resolveAtSeconds: parsed.scenario.resolveAtSeconds }
      : {}),
    ...(parsed.scenario.liveStateChanges !== undefined
      ? { liveStateChanges: parsed.scenario.liveStateChanges }
      : {}),
    ...(Object.keys(scheduleResponses).length > 0 ? { scheduleResponses } : {}),
    ...(parsed.scenario.maxVirtualSeconds !== undefined
      ? { maxVirtualSeconds: parsed.scenario.maxVirtualSeconds }
      : {}),
  });
}
