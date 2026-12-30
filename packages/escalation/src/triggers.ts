import { type EvaluateConditionPorts, evaluateCondition } from "./conditions";
import { normalizeEscalationPath } from "./normalize";
import type {
  EscalationPathDefinition,
  EvaluationContext,
  TriggerSourceContext,
} from "./schema";

export type AlertTriggerSignal = {
  sourceId: number;
  sourceKind: string;
  sourceName: string;
  dedupKey: string;
  title: string;
  summary?: string | null;
  severity: string;
  sourceUrl?: string | null;
  labels: Record<string, string>;
  triggeredAt: string;
  now: Date;
};

export type TriggerEvaluation = {
  triggerId: string;
  matched: boolean;
  reason: string;
};

export type TriggerMatchResult =
  | {
      matched: true;
      triggerId: string;
      triggerLabel?: string;
      summary: string;
      evaluations: TriggerEvaluation[];
    }
  | {
      matched: false;
      evaluations: TriggerEvaluation[];
    };

export function buildAlertSourceContext(
  signal: AlertTriggerSignal,
  triggerId: string | null,
): TriggerSourceContext {
  return {
    id: signal.sourceId,
    kind: signal.sourceKind,
    name: signal.sourceName,
    dedupKey: signal.dedupKey,
    url: signal.sourceUrl ?? null,
    triggerId,
  };
}

/** Evaluates triggers in order and returns the first match for the path. */
export async function matchEscalationTriggers(
  definition: EscalationPathDefinition,
  signal: AlertTriggerSignal,
  ports: EvaluateConditionPorts = {},
): Promise<TriggerMatchResult> {
  const normalized = normalizeEscalationPath(definition);
  const triggers = normalized.triggers ?? [];
  const evaluations: TriggerEvaluation[] = [];

  for (const trigger of triggers) {
    if (trigger.type !== "alert_source") continue;

    if (trigger.sourceIds && !trigger.sourceIds.includes(signal.sourceId)) {
      evaluations.push({
        triggerId: trigger.id,
        matched: false,
        reason: "source_id_mismatch",
      });
      continue;
    }

    if (trigger.sourceKinds) {
      const targetKind = signal.sourceKind.toLowerCase();
      const matchedKind = trigger.sourceKinds.some(
        (kind) => kind.toLowerCase() === targetKind,
      );
      if (!matchedKind) {
        evaluations.push({
          triggerId: trigger.id,
          matched: false,
          reason: "source_kind_mismatch",
        });
        continue;
      }
    }

    let summary = "matched alert source";
    if (trigger.where) {
      const evalCtx: EvaluationContext = {
        trigger: {
          title: signal.title,
          summary: signal.summary ?? null,
          severity: signal.severity,
          attributes: signal.labels,
          source: buildAlertSourceContext(signal, trigger.id),
          triggeredAt: signal.triggeredAt,
        },
        liveState: {
          severity: signal.severity,
          liveAttributes: {},
        },
        runStartedAt: signal.triggeredAt,
        now: signal.now,
      };
      const condResult = await evaluateCondition(trigger.where, evalCtx, {
        definition: normalized,
        scheduleResolver: ports.scheduleResolver,
      });
      if (!condResult.matched) {
        evaluations.push({
          triggerId: trigger.id,
          matched: false,
          reason: condResult.summary,
        });
        continue;
      }
      summary = condResult.summary;
    }

    evaluations.push({
      triggerId: trigger.id,
      matched: true,
      reason: summary,
    });
    return {
      matched: true,
      triggerId: trigger.id,
      ...(trigger.label !== undefined ? { triggerLabel: trigger.label } : {}),
      summary,
      evaluations,
    };
  }

  return { matched: false, evaluations };
}
