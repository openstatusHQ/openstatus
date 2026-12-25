import { assertNever } from "./errors";
import type {
  EscalationPathDefinition,
  EscalationStep,
  EscalationTrigger,
  NormalizedBranchCase,
  NormalizedEscalationPathDefinition,
  NormalizedEscalationStep,
  NormalizedEscalationTrigger,
} from "./schema";

const MAX_ID_LENGTH = 64;

function isAsciiAlphaNum(code: number): boolean {
  return (code >= 97 && code <= 122) || (code >= 48 && code <= 57);
}

function trimTrailingSeparators(value: string): string {
  let end = value.length;
  while (end > 0) {
    const ch = value[end - 1];
    if (ch !== "-" && ch !== "_") break;
    end -= 1;
  }
  return end === value.length ? value : value.slice(0, end);
}

function slugifyBase(input: string): string {
  const lower = input.toLowerCase();
  let out = "";
  let prevDash = false;
  for (let i = 0; i < lower.length; i += 1) {
    const ch = lower[i] ?? "";
    const code = lower.charCodeAt(i);
    if (isAsciiAlphaNum(code)) {
      out += ch;
      prevDash = false;
    } else if (ch === "_") {
      if (out.length > 0) {
        out += "_";
        prevDash = false;
      }
    } else if (out.length > 0 && !prevDash) {
      out += "-";
      prevDash = true;
    }
  }
  return trimTrailingSeparators(out).slice(0, MAX_ID_LENGTH);
}

function allocateUniqueId(
  preferred: string,
  usedIds: Set<string>,
  fallbackPrefix: string,
): string {
  const base = slugifyBase(preferred) || fallbackPrefix;
  if (!usedIds.has(base)) {
    usedIds.add(base);
    return base;
  }

  let suffix = 2;
  while (true) {
    const tail = `-${suffix}`;
    const trimmedBase = trimTrailingSeparators(
      base.slice(0, MAX_ID_LENGTH - tail.length),
    );
    const candidate = `${trimmedBase || "step"}${tail}`;
    if (!usedIds.has(candidate)) {
      usedIds.add(candidate);
      return candidate;
    }
    suffix += 1;
  }
}

function collectExplicitIds(
  steps: readonly EscalationStep[],
  usedIds: Set<string>,
): void {
  for (const step of steps) {
    if (step.id) usedIds.add(step.id);
    switch (step.type) {
      case "branch":
        for (const branchCase of step.cases) {
          if (branchCase.id) usedIds.add(branchCase.id);
          collectExplicitIds(branchCase.then, usedIds);
        }
        if (step.else) collectExplicitIds(step.else, usedIds);
        break;
      case "repeat":
        collectExplicitIds(step.steps, usedIds);
        break;
      case "notify":
      case "wait":
      case "wait_until":
      case "end":
        break;
      default:
        assertNever(step, "Unknown escalation step type");
    }
  }
}

function normalizeSteps(
  steps: readonly EscalationStep[],
  usedIds: Set<string>,
  typeCounters: Map<string, number>,
): NormalizedEscalationStep[] {
  const result: NormalizedEscalationStep[] = [];

  const nextAutoId = (step: EscalationStep): string => {
    if (step.id) return step.id;

    if (step.label) {
      const slug = slugifyBase(step.label);
      if (slug) return allocateUniqueId(slug, usedIds, step.type);
    }

    let count = (typeCounters.get(step.type) ?? 0) + 1;
    while (true) {
      const candidate = `${step.type}-${count}`;
      if (!usedIds.has(candidate)) {
        typeCounters.set(step.type, count);
        usedIds.add(candidate);
        return candidate;
      }
      count += 1;
    }
  };

  for (const step of steps) {
    const id = nextAutoId(step);
    switch (step.type) {
      case "notify":
        result.push({ ...step, id });
        break;
      case "wait":
        result.push({ ...step, id });
        break;
      case "wait_until":
        result.push({ ...step, id });
        break;
      case "end":
        result.push({ ...step, id });
        break;
      case "branch": {
        const cases: NormalizedBranchCase[] = step.cases.map(
          (branchCase, index) => {
            const caseId =
              branchCase.id ??
              allocateUniqueId(`${id}-case-${index}`, usedIds, `case-${index}`);
            return {
              ...branchCase,
              id: caseId,
              then: normalizeSteps(branchCase.then, usedIds, typeCounters),
            };
          },
        );
        const normalizedElse = step.else
          ? normalizeSteps(step.else, usedIds, typeCounters)
          : undefined;
        result.push({
          id,
          type: "branch",
          ...(step.label !== undefined ? { label: step.label } : {}),
          cases,
          ...(normalizedElse !== undefined ? { else: normalizedElse } : {}),
        });
        break;
      }
      case "repeat":
        result.push({
          ...step,
          id,
          steps: normalizeSteps(step.steps, usedIds, typeCounters),
        });
        break;
      default:
        assertNever(step, "Unknown escalation step type");
    }
  }

  return result;
}

function normalizeTriggers(
  triggers: readonly EscalationTrigger[],
): NormalizedEscalationTrigger[] {
  const usedIds = new Set<string>();
  for (const trigger of triggers) {
    if (trigger.id) usedIds.add(trigger.id);
  }
  let counter = 0;
  return triggers.map((trigger) => {
    if (trigger.id) return { ...trigger, id: trigger.id };
    if (trigger.label) {
      const slug = slugifyBase(trigger.label);
      if (slug) {
        return {
          ...trigger,
          id: allocateUniqueId(slug, usedIds, "alert-source"),
        };
      }
    }
    const prefix = trigger.type.replace(/_/g, "-");
    counter += 1;
    while (usedIds.has(`${prefix}-${counter}`)) {
      counter += 1;
    }
    const id = `${prefix}-${counter}`;
    usedIds.add(id);
    return { ...trigger, id };
  });
}

/** Idempotently assigns unique slug IDs to omitted steps/cases while reserving explicit IDs first to avoid forward collisions. */
export function normalizeEscalationPath(
  definition: EscalationPathDefinition,
): NormalizedEscalationPathDefinition {
  const { triggers: rawTriggers, steps: rawSteps, ...rest } = definition;
  const usedIds = new Set<string>();
  collectExplicitIds(rawSteps, usedIds);
  const typeCounters = new Map<string, number>();
  const normalizedTriggers = rawTriggers
    ? normalizeTriggers(rawTriggers)
    : undefined;

  return {
    ...rest,
    ...(normalizedTriggers !== undefined
      ? { triggers: normalizedTriggers }
      : {}),
    steps: normalizeSteps(rawSteps, usedIds, typeCounters),
  };
}
