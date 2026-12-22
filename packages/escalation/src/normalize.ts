import { assertNever } from "./errors";
import type {
  EscalationPathDefinition,
  EscalationStep,
  NormalizedBranchCase,
  NormalizedEscalationPathDefinition,
  NormalizedEscalationStep,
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

/**
 * Two-pass normalization that guarantees every step and branch case has a
 * unique slug ID while preserving all caller-supplied IDs verbatim:
 * - Pass 1 collects every explicit step and case ID so auto-assigned IDs never
 *   collide forward with explicit IDs appearing later in the tree.
 * - Pass 2 fills omitted IDs deterministically. Idempotent.
 */
export function normalizeEscalationPath(
  definition: EscalationPathDefinition,
): NormalizedEscalationPathDefinition {
  const usedIds = new Set<string>();
  collectExplicitIds(definition.steps, usedIds);
  const typeCounters = new Map<string, number>();

  return {
    ...definition,
    steps: normalizeSteps(definition.steps, usedIds, typeCounters),
  };
}
