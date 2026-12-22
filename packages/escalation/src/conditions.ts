import { ScheduleResolutionError, assertNever } from "./errors";
import { resolveDotPath } from "./path";
import type {
  Condition,
  EscalationPathDefinition,
  EvaluationContext,
  FieldOp,
  LoopContext,
  Primitive,
} from "./schema";
import { isInWorkingHours } from "./time";
import { resolveWorkingHoursRef } from "./validate";

export type ScheduleResolution = {
  onCallUserIds: number[];
  hasOverride: boolean;
};

export interface ScheduleResolver {
  resolveSchedule(scheduleId: number, at: Date): Promise<ScheduleResolution>;
}

export const stubScheduleResolver: ScheduleResolver = {
  async resolveSchedule() {
    return { onCallUserIds: [], hasOverride: false };
  },
};

export type ConditionResult = {
  matched: boolean;
  summary: string;
};

export type EvaluateConditionPorts = {
  definition?: Pick<EscalationPathDefinition, "timezone" | "workingHours">;
  scheduleResolver?: ScheduleResolver;
};

export type EvaluateConditionOptions = {
  loop?: LoopContext | null;
};

/**
 * Builds the unified evaluation root for both `field` conditions and
 * `{{path}}` templates. Top-level `severity` and `attributes` reflect live
 * state overlaid onto the trigger snapshot; `trigger.*` stays immutable.
 */
export function buildEvaluationRoot(
  evalCtx: EvaluationContext,
  loop: LoopContext | null = null,
): Record<string, unknown> {
  const elapsedSeconds = Math.max(
    0,
    Math.floor(
      (evalCtx.now.getTime() - Date.parse(evalCtx.runStartedAt)) / 1000,
    ),
  );
  return {
    title: evalCtx.trigger.title,
    summary: evalCtx.trigger.summary ?? null,
    severity: evalCtx.liveState.severity,
    elapsedSeconds,
    attributes: {
      ...evalCtx.trigger.attributes,
      ...evalCtx.liveState.liveAttributes,
    },
    trigger: {
      title: evalCtx.trigger.title,
      summary: evalCtx.trigger.summary ?? null,
      severity: evalCtx.trigger.severity,
      attributes: evalCtx.trigger.attributes,
    },
    loop,
  };
}

function valuesEqual(
  actual: unknown,
  expected: Primitive,
  caseInsensitive: boolean,
): boolean {
  if (
    caseInsensitive &&
    typeof actual === "string" &&
    typeof expected === "string"
  ) {
    return actual.toLowerCase() === expected.toLowerCase();
  }
  return actual === expected;
}

function evaluateFieldOperator(
  actual: unknown,
  op: FieldOp,
  expected: Primitive | Primitive[] | undefined,
  caseInsensitive: boolean,
): boolean {
  if (op === "exists") return actual !== undefined;
  if (op === "not_exists") return actual === undefined;

  // Missing fields intentionally evaluate to `false` for all other operators,
  // including `not_eq` / `not_in` / `not_contains` (distinct from `not(eq)`).
  if (actual === undefined) return false;

  switch (op) {
    case "eq":
      return valuesEqual(actual, expected as Primitive, caseInsensitive);
    case "not_eq":
      return !valuesEqual(actual, expected as Primitive, caseInsensitive);
    case "in":
      return (
        Array.isArray(expected) &&
        expected.some((item) => valuesEqual(actual, item, caseInsensitive))
      );
    case "not_in":
      return (
        Array.isArray(expected) &&
        !expected.some((item) => valuesEqual(actual, item, caseInsensitive))
      );
    case "gt":
      return (
        typeof actual === "number" &&
        typeof expected === "number" &&
        actual > expected
      );
    case "gte":
      return (
        typeof actual === "number" &&
        typeof expected === "number" &&
        actual >= expected
      );
    case "lt":
      return (
        typeof actual === "number" &&
        typeof expected === "number" &&
        actual < expected
      );
    case "lte":
      return (
        typeof actual === "number" &&
        typeof expected === "number" &&
        actual <= expected
      );
    case "contains": {
      if (typeof actual === "string" && typeof expected === "string") {
        return caseInsensitive
          ? actual.toLowerCase().includes(expected.toLowerCase())
          : actual.includes(expected);
      }
      if (Array.isArray(actual)) {
        return actual.some((item) =>
          valuesEqual(item, expected as Primitive, caseInsensitive),
        );
      }
      return false;
    }
    case "not_contains": {
      if (typeof actual === "string" && typeof expected === "string") {
        return !(caseInsensitive
          ? actual.toLowerCase().includes(expected.toLowerCase())
          : actual.includes(expected));
      }
      if (Array.isArray(actual)) {
        return !actual.some((item) =>
          valuesEqual(item, expected as Primitive, caseInsensitive),
        );
      }
      return false;
    }
    case "starts_with":
      if (typeof actual !== "string" || typeof expected !== "string") {
        return false;
      }
      return caseInsensitive
        ? actual.toLowerCase().startsWith(expected.toLowerCase())
        : actual.startsWith(expected);
    case "ends_with":
      if (typeof actual !== "string" || typeof expected !== "string") {
        return false;
      }
      return caseInsensitive
        ? actual.toLowerCase().endsWith(expected.toLowerCase())
        : actual.endsWith(expected);
    default:
      assertNever(op, "Unknown field operator");
  }
}

export async function evaluateCondition(
  condition: Condition,
  evalCtx: EvaluationContext,
  ports: EvaluateConditionPorts = {},
  opts: EvaluateConditionOptions = {},
): Promise<ConditionResult> {
  switch (condition.type) {
    case "all": {
      const summaries: string[] = [];
      for (const child of condition.conditions) {
        const res = await evaluateCondition(child, evalCtx, ports, opts);
        summaries.push(res.summary);
        if (!res.matched) {
          return {
            matched: false,
            summary: `all failed (${summaries.join("; ")})`,
          };
        }
      }
      return {
        matched: true,
        summary: `all matched (${summaries.join("; ")})`,
      };
    }
    case "any": {
      const summaries: string[] = [];
      for (const child of condition.conditions) {
        const res = await evaluateCondition(child, evalCtx, ports, opts);
        summaries.push(res.summary);
        if (res.matched) {
          return {
            matched: true,
            summary: `any matched (${summaries.join("; ")})`,
          };
        }
      }
      return {
        matched: false,
        summary: `any failed (${summaries.join("; ")})`,
      };
    }
    case "not": {
      const inner = await evaluateCondition(
        condition.condition,
        evalCtx,
        ports,
        opts,
      );
      return {
        matched: !inner.matched,
        summary: `not (${inner.summary}) => ${!inner.matched}`,
      };
    }
    case "working_hours": {
      const resolved = resolveWorkingHoursRef(
        ports.definition ?? {},
        condition.workingHours,
      );
      if (!resolved) {
        const label =
          typeof condition.workingHours === "string"
            ? condition.workingHours
            : "inline";
        return {
          matched: false,
          summary: `working_hours "${label}" could not be resolved`,
        };
      }
      const matched = isInWorkingHours(
        evalCtx.now,
        resolved.definition.windows,
        resolved.timeZone,
      );
      const label =
        typeof condition.workingHours === "string"
          ? condition.workingHours
          : "inline";
      return {
        matched,
        summary: `working_hours ${label} (${resolved.timeZone}) => ${matched}`,
      };
    }
    case "field": {
      const root = buildEvaluationRoot(evalCtx, opts.loop ?? null);
      const actual = resolveDotPath(root, condition.path);
      const matched = evaluateFieldOperator(
        actual,
        condition.op,
        condition.value,
        condition.caseInsensitive === true,
      );
      const renderedValue =
        condition.value !== undefined
          ? ` ${JSON.stringify(condition.value)}`
          : "";
      return {
        matched,
        summary: `${condition.path} ${condition.op}${renderedValue} (actual=${actual === undefined ? "undefined" : JSON.stringify(actual)}) => ${matched}`,
      };
    }
    case "schedule": {
      const resolver = ports.scheduleResolver ?? stubScheduleResolver;
      const isStub = resolver === stubScheduleResolver;
      let resolution: ScheduleResolution;
      try {
        resolution = await resolver.resolveSchedule(
          condition.scheduleId,
          evalCtx.now,
        );
      } catch (cause) {
        throw new ScheduleResolutionError(condition.scheduleId, cause);
      }

      let matched = false;
      switch (condition.predicate) {
        case "has_oncall":
          matched = resolution.onCallUserIds.length > 0;
          break;
        case "no_oncall":
          matched = resolution.onCallUserIds.length === 0;
          break;
        case "has_override":
          matched = resolution.hasOverride === true;
          break;
        default:
          assertNever(condition.predicate, "Unknown schedule predicate");
      }
      const stubSuffix = isStub ? " (stubbed in v1)" : "";
      return {
        matched,
        summary: `schedule #${condition.scheduleId} ${condition.predicate} => ${matched}${stubSuffix}`,
      };
    }
    default:
      assertNever(condition, "Unknown condition type");
  }
}
