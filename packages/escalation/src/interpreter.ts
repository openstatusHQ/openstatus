import {
  type ScheduleResolver,
  buildEvaluationRoot,
  evaluateCondition,
} from "./conditions";
import {
  type ExecutionFrame,
  type ExecutionState,
  cloneExecutionState,
} from "./cursor";
import { assertNever } from "./errors";
import type {
  EvaluationContext,
  LoopContext,
  NormalizedEscalationPathDefinition,
  NormalizedEscalationStep,
  NotificationTarget,
} from "./schema";
import { renderTemplate } from "./template";
import {
  computeWaitUntilSeconds,
  formatDurationSeconds,
  parseDurationSeconds,
} from "./time";
import { resolveWorkingHoursRef } from "./validate";

export const DEFAULT_MAX_TRANSITIONS_PER_TICK = 100;
export const DEFAULT_WAIT_UNTIL_MAX_WAIT = "7d";
export const DEFAULT_NOTIFY_MESSAGE_TEMPLATE = "[{{severity}}] {{title}}";

export type NotifyIntent = {
  nodeId: string;
  stepLabel?: string;
  targets: NotificationTarget[];
  urgency: "high" | "low";
  renderedTitle: string;
  renderedMessage: string;
};

export type TraceEntry = {
  nodeId: string | null;
  type:
    | "condition_evaluated"
    | "loop_iteration"
    | "notify_queued"
    | "waiting"
    | "completed"
    | "failed";
  summary: string;
  metadata?: Record<string, unknown>;
};

export type AdvanceResult =
  | {
      outcome: "waiting";
      waitNodeId: string;
      waitSeconds: number;
      nextState: ExecutionState;
      intents: NotifyIntent[];
      trace: TraceEntry[];
    }
  | {
      outcome: "completed";
      reason: string;
      nextState: ExecutionState;
      intents: NotifyIntent[];
      trace: TraceEntry[];
    }
  | {
      outcome: "failed";
      error: string;
      nextState: ExecutionState;
      intents: NotifyIntent[];
      trace: TraceEntry[];
    };

export type AdvanceRunPorts = {
  scheduleResolver?: ScheduleResolver;
};

export type AdvanceRunOptions = {
  maxTransitionsPerTick?: number;
};

function indexSteps(
  steps: readonly NormalizedEscalationStep[],
  map: Map<string, NormalizedEscalationStep>,
): void {
  for (const step of steps) {
    map.set(step.id, step);
    switch (step.type) {
      case "branch":
        for (const branchCase of step.cases) {
          indexSteps(branchCase.then, map);
        }
        if (step.else) indexSteps(step.else, map);
        break;
      case "repeat":
        indexSteps(step.steps, map);
        break;
      case "notify":
      case "wait":
      case "wait_until":
      case "end":
        break;
      default:
        assertNever(step, "Unknown normalized step type");
    }
  }
}

function getActiveLoopContext(
  frames: readonly ExecutionFrame[],
  stepIndex: Map<string, NormalizedEscalationStep>,
  excludeTop = false,
): LoopContext | null {
  const start = excludeTop ? frames.length - 2 : frames.length - 1;
  for (let i = start; i >= 0; i -= 1) {
    const frame = frames[i];
    if (frame?.kind === "repeat") {
      const step = stepIndex.get(frame.ownerStepId);
      if (step?.type === "repeat") {
        return {
          iteration: frame.iteration + 1,
          maxIterations: step.maxIterations,
        };
      }
    }
  }
  return null;
}

function resolveFrameSteps(
  frame: ExecutionFrame,
  definition: NormalizedEscalationPathDefinition,
  stepIndex: Map<string, NormalizedEscalationStep>,
):
  | { ok: true; steps: readonly NormalizedEscalationStep[] }
  | { ok: false; error: string } {
  switch (frame.kind) {
    case "root":
      return { ok: true, steps: definition.steps };
    case "branch": {
      const owner = stepIndex.get(frame.ownerStepId);
      if (!owner || owner.type !== "branch") {
        return {
          ok: false,
          error: `Corrupted cursor: branch ownerStepId "${frame.ownerStepId}" not found`,
        };
      }
      if (frame.branch.kind === "else") {
        return { ok: true, steps: owner.else ?? [] };
      }
      const matchedCaseId = frame.branch.caseId;
      const found = owner.cases.find((c) => c.id === matchedCaseId);
      if (!found) {
        return {
          ok: false,
          error: `Corrupted cursor: branch caseId "${matchedCaseId}" not found on "${frame.ownerStepId}"`,
        };
      }
      return { ok: true, steps: found.then };
    }
    case "repeat": {
      const owner = stepIndex.get(frame.ownerStepId);
      if (!owner || owner.type !== "repeat") {
        return {
          ok: false,
          error: `Corrupted cursor: repeat ownerStepId "${frame.ownerStepId}" not found`,
        };
      }
      return { ok: true, steps: owner.steps };
    }
    default:
      assertNever(frame, "Unknown execution frame kind");
  }
}

/**
 * Pure, resumable step interpreter. Never sends notifications or writes DB rows
 * directly — returns accumulated `NotifyIntent[]` and `TraceEntry[]` so the
 * caller commits state, trace, deliveries, and the next wait job atomically.
 *
 * Failure model:
 * - Structural/safety failures (corrupted cursor, `maxTransitionsPerTick`) return
 *   `{ outcome: "failed", error, nextState, intents, trace }`, preserving earlier
 *   trace entries.
 * - External port failures (`ScheduleResolutionError`) are thrown so the outbox
 *   retries the step with backoff.
 */
export async function advanceRun(
  definition: NormalizedEscalationPathDefinition,
  state: ExecutionState,
  evalCtx: EvaluationContext,
  ports: AdvanceRunPorts = {},
  opts: AdvanceRunOptions = {},
): Promise<AdvanceResult> {
  const maxTransitionsPerTick =
    opts.maxTransitionsPerTick ?? DEFAULT_MAX_TRANSITIONS_PER_TICK;
  const nextState = cloneExecutionState(state);
  const intents: NotifyIntent[] = [];
  const trace: TraceEntry[] = [];
  const stepIndex = new Map<string, NormalizedEscalationStep>();
  indexSteps(definition.steps, stepIndex);

  const conditionPorts = {
    definition,
    ...(ports.scheduleResolver
      ? { scheduleResolver: ports.scheduleResolver }
      : {}),
  };

  let transitions = 0;

  while (nextState.frames.length > 0) {
    if (transitions >= maxTransitionsPerTick) {
      const error = `Exceeded max transitions per tick (${maxTransitionsPerTick})`;
      trace.push({ nodeId: null, type: "failed", summary: error });
      return { outcome: "failed", error, nextState, intents, trace };
    }

    const frame = nextState.frames[nextState.frames.length - 1];
    if (!frame) break;
    const resolved = resolveFrameSteps(frame, definition, stepIndex);
    if (!resolved.ok) {
      trace.push({ nodeId: null, type: "failed", summary: resolved.error });
      return {
        outcome: "failed",
        error: resolved.error,
        nextState,
        intents,
        trace,
      };
    }

    if (frame.nextIndex >= resolved.steps.length) {
      if (frame.kind === "repeat") {
        const owner = stepIndex.get(frame.ownerStepId);
        if (!owner || owner.type !== "repeat") {
          const error = `Corrupted cursor: repeat ownerStepId "${frame.ownerStepId}" not found`;
          trace.push({
            nodeId: frame.ownerStepId,
            type: "failed",
            summary: error,
          });
          return { outcome: "failed", error, nextState, intents, trace };
        }

        const nextIteration = frame.iteration + 1;
        if (nextIteration >= owner.maxIterations) {
          nextState.frames.pop();
          continue;
        }

        if (owner.stopWhen) {
          const enclosingLoop = getActiveLoopContext(
            nextState.frames,
            stepIndex,
            true,
          );
          const stopResult = await evaluateCondition(
            owner.stopWhen,
            evalCtx,
            conditionPorts,
            { loop: enclosingLoop },
          );
          trace.push({
            nodeId: owner.id,
            type: "condition_evaluated",
            summary: `repeat stopWhen: ${stopResult.summary}`,
            metadata: { matched: stopResult.matched, phase: "loop_continue" },
          });
          if (stopResult.matched) {
            nextState.frames.pop();
            continue;
          }
        }

        frame.iteration = nextIteration;
        frame.nextIndex = 0;
        transitions += 1;
        trace.push({
          nodeId: owner.id,
          type: "loop_iteration",
          summary: `Starting iteration ${nextIteration + 1}/${owner.maxIterations}`,
          metadata: {
            iteration: nextIteration + 1,
            maxIterations: owner.maxIterations,
          },
        });
        continue;
      }

      nextState.frames.pop();
      continue;
    }

    const step = resolved.steps[frame.nextIndex];
    if (!step) {
      nextState.frames.pop();
      continue;
    }
    transitions += 1;
    nextState.totalStepsExecuted += 1;
    const loopCtx = getActiveLoopContext(nextState.frames, stepIndex);

    switch (step.type) {
      case "notify": {
        const root = buildEvaluationRoot(evalCtx, loopCtx);
        const renderedTitle = step.title
          ? renderTemplate(step.title, root)
          : evalCtx.trigger.title;
        const renderedMessage = renderTemplate(
          step.message ?? DEFAULT_NOTIFY_MESSAGE_TEMPLATE,
          root,
        );

        intents.push({
          nodeId: step.id,
          ...(step.label !== undefined ? { stepLabel: step.label } : {}),
          targets: step.targets,
          urgency: step.urgency,
          renderedTitle,
          renderedMessage,
        });
        trace.push({
          nodeId: step.id,
          type: "notify_queued",
          summary: `Queued ${step.targets.length} notification(s) (${step.urgency} urgency)`,
          metadata: {
            urgency: step.urgency,
            targetCount: step.targets.length,
            renderedTitle,
          },
        });
        frame.nextIndex += 1;
        break;
      }

      case "wait": {
        const waitSeconds = parseDurationSeconds(step.duration);
        frame.nextIndex += 1;
        trace.push({
          nodeId: step.id,
          type: "waiting",
          summary: `Waiting ${step.duration} (${waitSeconds}s)`,
          metadata: { waitSeconds, duration: step.duration },
        });
        return {
          outcome: "waiting",
          waitNodeId: step.id,
          waitSeconds,
          nextState,
          intents,
          trace,
        };
      }

      case "wait_until": {
        const wh = resolveWorkingHoursRef(definition, step.workingHours);
        if (!wh) {
          const refLabel =
            typeof step.workingHours === "string"
              ? step.workingHours
              : "inline";
          const error = `wait_until step "${step.id}" could not resolve workingHours "${refLabel}"`;
          trace.push({ nodeId: step.id, type: "failed", summary: error });
          return { outcome: "failed", error, nextState, intents, trace };
        }

        const maxWaitSeconds = parseDurationSeconds(
          step.maxWait ?? DEFAULT_WAIT_UNTIL_MAX_WAIT,
        );
        const waitSeconds = computeWaitUntilSeconds(
          evalCtx.now,
          wh.definition.windows,
          wh.timeZone,
          maxWaitSeconds,
        );

        frame.nextIndex += 1;
        if (waitSeconds === null) {
          trace.push({
            nodeId: step.id,
            type: "condition_evaluated",
            summary: `Already inside working hours (${wh.timeZone}); continuing immediately`,
            metadata: { inWindow: true, timeZone: wh.timeZone },
          });
          break;
        }

        trace.push({
          nodeId: step.id,
          type: "waiting",
          summary: `Waiting until next working-hours window (${formatDurationSeconds(waitSeconds)} / ${waitSeconds}s, max ${step.maxWait ?? DEFAULT_WAIT_UNTIL_MAX_WAIT})`,
          metadata: {
            waitSeconds,
            maxWaitSeconds,
            timeZone: wh.timeZone,
          },
        });
        return {
          outcome: "waiting",
          waitNodeId: step.id,
          waitSeconds,
          nextState,
          intents,
          trace,
        };
      }

      case "branch": {
        // Advance parent nextIndex BEFORE pushing child frame.
        frame.nextIndex += 1;
        let matchedCaseId: string | null = null;
        for (const branchCase of step.cases) {
          const res = await evaluateCondition(
            branchCase.when,
            evalCtx,
            conditionPorts,
            { loop: loopCtx },
          );
          trace.push({
            nodeId: step.id,
            type: "condition_evaluated",
            summary: `${branchCase.label ?? branchCase.id}: ${res.summary}`,
            metadata: { caseId: branchCase.id, matched: res.matched },
          });
          if (res.matched) {
            matchedCaseId = branchCase.id;
            break;
          }
        }

        if (matchedCaseId !== null) {
          nextState.frames.push({
            kind: "branch",
            ownerStepId: step.id,
            branch: { kind: "matched", caseId: matchedCaseId },
            nextIndex: 0,
          });
        } else if (step.else && step.else.length > 0) {
          nextState.frames.push({
            kind: "branch",
            ownerStepId: step.id,
            branch: { kind: "else" },
            nextIndex: 0,
          });
        }
        break;
      }

      case "repeat": {
        // Advance parent nextIndex BEFORE pushing repeat frame.
        frame.nextIndex += 1;
        if (step.stopWhen) {
          // Entry stopWhen runs in the ENCLOSING loop context (before iter 1).
          const stopResult = await evaluateCondition(
            step.stopWhen,
            evalCtx,
            conditionPorts,
            { loop: loopCtx },
          );
          trace.push({
            nodeId: step.id,
            type: "condition_evaluated",
            summary: `repeat stopWhen: ${stopResult.summary}`,
            metadata: { matched: stopResult.matched, phase: "loop_entry" },
          });
          if (stopResult.matched) {
            break;
          }
        }

        nextState.frames.push({
          kind: "repeat",
          ownerStepId: step.id,
          iteration: 0,
          nextIndex: 0,
        });
        trace.push({
          nodeId: step.id,
          type: "loop_iteration",
          summary: `Starting iteration 1/${step.maxIterations}`,
          metadata: { iteration: 1, maxIterations: step.maxIterations },
        });
        break;
      }

      case "end": {
        const reason = step.reason ?? "Escalation ended";
        nextState.frames = [];
        trace.push({
          nodeId: step.id,
          type: "completed",
          summary: reason,
        });
        return {
          outcome: "completed",
          reason,
          nextState,
          intents,
          trace,
        };
      }

      default:
        assertNever(step, "Unknown normalized step type");
    }
  }

  const reason = "Escalation path exhausted";
  trace.push({ nodeId: null, type: "completed", summary: reason });
  return {
    outcome: "completed",
    reason,
    nextState,
    intents,
    trace,
  };
}
