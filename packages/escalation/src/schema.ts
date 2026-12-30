import { z } from "zod";

import { assertNever } from "./errors";
import { WEEKDAYS, isValidClockTime, tryParseDurationSeconds } from "./time";

export type { Weekday } from "./time";

/**
 * Naming convention:
 * - Object keys and `field` / template paths use `camelCase`.
 * - Enum, `type`, and operator values use `snake_case`.
 */

export const NODE_ID_REGEX = /^[a-z0-9][a-z0-9_-]{0,63}$/;
export const MAX_NESTING_DEPTH = 6;
export const MAX_TOTAL_NODES = 100;
export const MAX_REPEAT_ITERATIONS = 20;
export const MAX_TRIGGERS = 20;

export const KNOWN_SEVERITIES = ["critical", "major", "minor", "info"] as const;
export type KnownSeverity = (typeof KNOWN_SEVERITIES)[number];

export const FIELD_OPS = [
  "exists",
  "not_exists",
  "in",
  "not_in",
  "gt",
  "gte",
  "lt",
  "lte",
  "eq",
  "not_eq",
  "contains",
  "not_contains",
  "starts_with",
  "ends_with",
] as const;

export type FieldOp = (typeof FIELD_OPS)[number];

export const CASE_INSENSITIVE_OPS = new Set<FieldOp>([
  "eq",
  "not_eq",
  "in",
  "not_in",
  "contains",
  "not_contains",
  "starts_with",
  "ends_with",
]);

export const NUMERIC_ONLY_OPS = new Set<FieldOp>(["gt", "gte", "lt", "lte"]);

export const VALID_PATH_ROOTS = [
  "title",
  "summary",
  "severity",
  "elapsedSeconds",
  "attributes",
  "source",
  "trigger",
  "loop",
] as const;

export const nodeIdSchema = z
  .string()
  .regex(
    NODE_ID_REGEX,
    "ID must match /^[a-z0-9][a-z0-9_-]{0,63}$/ (lowercase slug, max 64 chars)",
  )
  .describe("Stable step or branch case ID (lowercase slug, max 64 chars).");

export const durationStringSchema = z
  .string()
  .refine(
    (value) => tryParseDurationSeconds(value) !== null,
    'Duration must match /^(\\d+[smhd])+$/ summing to 1..604800 seconds ("1s" to "7d")',
  )
  .describe(
    'Human-scale duration string matching /^(\\d+[smhd])+$/ from "1s" to "7d" (1..604800 seconds), e.g., "30s", "5m", "1h30m", "3d".',
  );

export const weekdaySchema = z.enum(WEEKDAYS);

export const clockTimeSchema = z
  .string()
  .refine(
    (value) => isValidClockTime(value),
    'Clock time must be strict 24h "HH:MM" (00:00..23:59)',
  );

export const workingHoursWindowSchema = z.object({
  days: z
    .array(weekdaySchema)
    .min(1, "Window must include at least one weekday")
    .describe("Local weekdays when this window opens."),
  start: clockTimeSchema.describe('Window start time in 24h "HH:MM".'),
  end: clockTimeSchema.describe(
    'Window end time in 24h "HH:MM". When start > end the window spans overnight into the next local day.',
  ),
});

export type WorkingHoursWindow = z.infer<typeof workingHoursWindowSchema>;

export const workingHoursDefinitionSchema = z.object({
  timezone: z
    .string()
    .min(1)
    .optional()
    .describe(
      "IANA timezone. Optional when the root EscalationPathDefinition.timezone default is set.",
    ),
  windows: z
    .array(workingHoursWindowSchema)
    .min(1, "Working hours definition must include at least one window")
    .describe("Non-empty list of local time windows."),
});

export type WorkingHoursDefinition = z.infer<
  typeof workingHoursDefinitionSchema
>;

export const workingHoursRefSchema = z
  .union([z.string().regex(NODE_ID_REGEX), workingHoursDefinitionSchema])
  .describe(
    "Either a named key from root definition.workingHours or an inline { timezone?, windows } object.",
  );

export type WorkingHoursRef = z.infer<typeof workingHoursRefSchema>;

export const primitiveSchema = z.union([
  z.string(),
  z.number(),
  z.boolean(),
  z.null(),
]);

export type Primitive = z.infer<typeof primitiveSchema>;

export const notificationTargetSchema = z.discriminatedUnion("type", [
  z
    .object({
      type: z.literal("channel"),
      notificationId: z
        .number()
        .int()
        .positive()
        .describe("Workspace notification channel ID."),
    })
    .describe("Send to an existing workspace notification channel."),
  z
    .object({
      type: z.literal("user"),
      userId: z.number().int().positive(),
      method: z.enum(["push", "email", "sms", "slack_dm"]).optional(),
    })
    .describe(
      "Deferred v2 target: notifies a specific workspace user (accepted, emits a non-blocking warning, and is skipped in v1).",
    ),
  z
    .object({
      type: z.literal("schedule"),
      scheduleId: z.number().int().positive(),
      layer: z.enum(["primary", "secondary", "all"]).optional(),
    })
    .describe(
      "Deferred v2 target: notifies whoever is on call on a schedule (emits a non-blocking warning and is skipped in v1).",
    ),
]);

export type NotificationTarget = z.infer<typeof notificationTargetSchema>;

export type Condition =
  | { type: "all"; conditions: Condition[] }
  | { type: "any"; conditions: Condition[] }
  | { type: "not"; condition: Condition }
  | { type: "working_hours"; workingHours: WorkingHoursRef }
  | {
      type: "field";
      path: string;
      op: FieldOp;
      value?: Primitive | Primitive[];
      caseInsensitive?: boolean;
    }
  | {
      type: "schedule";
      scheduleId: number;
      predicate: "has_oncall" | "no_oncall" | "has_override";
    };

export function validateFieldOperatorValue(args: {
  op: FieldOp;
  value: Primitive | Primitive[] | undefined;
  caseInsensitive: boolean | undefined;
}): string | null {
  const { op, value, caseInsensitive } = args;

  if (caseInsensitive !== undefined && !CASE_INSENSITIVE_OPS.has(op)) {
    return `caseInsensitive is not allowed with operator "${op}"`;
  }

  switch (op) {
    case "exists":
    case "not_exists":
      return value !== undefined
        ? `Operator "${op}" must not specify a value`
        : null;
    case "in":
    case "not_in":
      return !Array.isArray(value)
        ? `Operator "${op}" requires an array value`
        : null;
    case "gt":
    case "gte":
    case "lt":
    case "lte":
      return typeof value !== "number" || !Number.isFinite(value)
        ? `Operator "${op}" requires a finite number value`
        : null;
    case "eq":
    case "not_eq":
      return value === undefined || Array.isArray(value)
        ? `Operator "${op}" requires a primitive value`
        : null;
    case "contains":
    case "not_contains":
      return typeof value !== "string" &&
        typeof value !== "number" &&
        typeof value !== "boolean"
        ? `Operator "${op}" requires a string, number, or boolean value`
        : null;
    case "starts_with":
    case "ends_with":
      return typeof value !== "string"
        ? `Operator "${op}" requires a string value`
        : null;
  }
}

const fieldConditionSchema = z
  .object({
    type: z.literal("field"),
    path: z
      .string()
      .min(1)
      .describe(
        "Dot-path into { title, summary, severity, elapsedSeconds, attributes, trigger: { title, summary, severity, attributes }, loop }. Top-level severity and attributes reflect live state; trigger.* is the immutable snapshot. Under attributes.*, flat dotted keys match before nested traversal.",
      ),
    op: z
      .enum(FIELD_OPS)
      .describe(
        'Comparison operator. Missing fields evaluate to false for all operators except "not_exists" — notably "not_eq"/"not_in"/"not_contains" return false when missing (unlike not(eq) which returns true). severity is a string scale ("critical" | "major" | "minor" | "info"), so use "in"/"eq" instead of numeric ops.',
      ),
    value: z
      .union([primitiveSchema, z.array(primitiveSchema)])
      .optional()
      .describe("Expected value for comparison (omit for exists/not_exists)."),
    caseInsensitive: z
      .boolean()
      .optional()
      .describe(
        "Case-insensitive string comparison (allowed on eq, not_eq, in, not_in, contains, not_contains, starts_with, ends_with).",
      ),
  })
  .superRefine((cond, ctx) => {
    const error = validateFieldOperatorValue({
      op: cond.op,
      value: cond.value,
      caseInsensitive: cond.caseInsensitive,
    });
    if (error) {
      ctx.addIssue({ code: "custom", message: error });
    }
  })
  .describe(
    "Evaluates a field from the current effective run state, immutable trigger.* snapshot, or enclosing loop.* context.",
  );

export const conditionSchema: z.ZodType<Condition> = z
  .lazy(() =>
    z.discriminatedUnion("type", [
      z
        .object({
          type: z.literal("all"),
          conditions: z.array(conditionSchema).min(1),
        })
        .describe("Logical AND over child conditions (short-circuits)."),
      z
        .object({
          type: z.literal("any"),
          conditions: z.array(conditionSchema).min(1),
        })
        .describe("Logical OR over child conditions (short-circuits)."),
      z
        .object({
          type: z.literal("not"),
          condition: conditionSchema,
        })
        .describe("Logical negation of a child condition."),
      z
        .object({
          type: z.literal("working_hours"),
          workingHours: workingHoursRefSchema,
        })
        .describe(
          "True when current local time falls within the referenced or inline working-hours windows (inherits root timezone).",
        ),
      fieldConditionSchema,
      z
        .object({
          type: z.literal("schedule"),
          scheduleId: z.number().int().positive(),
          predicate: z.enum(["has_oncall", "no_oncall", "has_override"]),
        })
        .describe(
          "Deferred v2 condition: checks on-call schedule coverage. Under the empty v1 stub, has_oncall/has_override evaluate to false and no_oncall evaluates to true (emits a non-blocking warning).",
        ),
    ]),
  )
  .meta({ id: "Condition" });

export type BranchCase = {
  id?: string;
  label?: string;
  when: Condition;
  then: EscalationStep[];
};

export type EscalationStep =
  | {
      id?: string;
      type: "notify";
      label?: string;
      targets: NotificationTarget[];
      urgency: "high" | "low";
      title?: string;
      message?: string;
    }
  | {
      id?: string;
      type: "wait";
      label?: string;
      duration: string;
    }
  | {
      id?: string;
      type: "wait_until";
      label?: string;
      workingHours: WorkingHoursRef;
      maxWait?: string;
    }
  | {
      id?: string;
      type: "branch";
      label?: string;
      cases: BranchCase[];
      else?: EscalationStep[];
    }
  | {
      id?: string;
      type: "repeat";
      label?: string;
      maxIterations: number;
      stopWhen?: Condition;
      steps: EscalationStep[];
    }
  | {
      id?: string;
      type: "end";
      label?: string;
      reason?: string;
    };

export const branchCaseSchema: z.ZodType<BranchCase> = z.lazy(() =>
  z.object({
    id: nodeIdSchema.optional(),
    label: z.string().optional(),
    when: conditionSchema,
    then: z.array(escalationStepSchema).min(1),
  }),
);

export const escalationStepSchema: z.ZodType<EscalationStep> = z
  .lazy(() =>
    z.discriminatedUnion("type", [
      z
        .object({
          id: nodeIdSchema.optional(),
          type: z.literal("notify"),
          label: z.string().optional(),
          targets: z.array(notificationTargetSchema).min(1),
          urgency: z.enum(["high", "low"]),
          title: z
            .string()
            .optional()
            .describe(
              "Optional title override supporting safe {{path}} interpolation (defaults to trigger.title).",
            ),
          message: z
            .string()
            .optional()
            .describe(
              'Optional message supporting safe {{path}} interpolation (defaults to "[{{severity}}] {{title}}").',
            ),
        })
        .describe("Queue async notifications to one or more targets."),
      z
        .object({
          id: nodeIdSchema.optional(),
          type: z.literal("wait"),
          label: z.string().optional(),
          duration: durationStringSchema,
        })
        .describe('Pause escalation for a fixed duration ("1s" to "7d").'),
      z
        .object({
          id: nodeIdSchema.optional(),
          type: z.literal("wait_until"),
          label: z.string().optional(),
          workingHours: workingHoursRefSchema,
          maxWait: durationStringSchema
            .optional()
            .describe(
              'Maximum hold duration ("1s" to "7d", default "7d"). When expired, execution continues to the next step even if still outside working hours.',
            ),
        })
        .describe(
          "Defer until the next working-hours window (continues immediately if already inside a window).",
        ),
      z
        .object({
          id: nodeIdSchema.optional(),
          type: z.literal("branch"),
          label: z.string().optional(),
          cases: z.array(branchCaseSchema).min(1),
          else: z.array(escalationStepSchema).optional(),
        })
        .describe(
          "Evaluate ordered cases and execute the first matching branch.",
        ),
      z
        .object({
          id: nodeIdSchema.optional(),
          type: z.literal("repeat"),
          label: z.string().optional(),
          maxIterations: z
            .number()
            .int()
            .min(1)
            .max(MAX_REPEAT_ITERATIONS)
            .describe("Maximum number of loop iterations (1..20)."),
          stopWhen: conditionSchema
            .optional()
            .describe(
              "Pre-check evaluated before iteration 1 and before each subsequent iteration (in the enclosing loop context).",
            ),
          steps: z
            .array(escalationStepSchema)
            .min(1, "repeat.steps must contain at least one step")
            .describe(
              "Non-empty body. Every non-end execution path must guarantee at least one fixed wait step.",
            ),
        })
        .describe(
          "Bounded loop (1..20 iterations). Requires a guaranteed fixed wait on every non-end path.",
        ),
      z
        .object({
          id: nodeIdSchema.optional(),
          type: z.literal("end"),
          label: z.string().optional(),
          reason: z.string().optional(),
        })
        .describe(
          "Optional early termination step. Exhausting root steps already completes the run.",
        ),
    ]),
  )
  .meta({ id: "EscalationStep" });

export const escalationTriggerSchema = z.discriminatedUnion("type", [
  z
    .object({
      id: nodeIdSchema.optional(),
      type: z.literal("alert_source"),
      label: z.string().optional(),
      sourceIds: z.array(z.number().int().positive()).min(1).optional(),
      sourceKinds: z.array(z.string().trim().min(1).max(64)).min(1).optional(),
      where: conditionSchema.optional(),
    })
    .describe("Start escalation when an inbound alert matches source filters."),
]);

export type EscalationTrigger = z.infer<typeof escalationTriggerSchema>;

export type NormalizedEscalationTrigger = Omit<EscalationTrigger, "id"> & {
  id: string;
};

export const escalationPathDefinitionSchema = z.object({
  schemaVersion: z.literal(1),
  timezone: z
    .string()
    .min(1)
    .optional()
    .describe(
      "Default IANA timezone inherited by workingHours entries, working_hours conditions, and wait_until steps that omit their own.",
    ),
  workingHours: z
    .record(z.string().regex(NODE_ID_REGEX), workingHoursDefinitionSchema)
    .optional()
    .describe(
      'Optional named working-hours definitions referenced by key via workingHours: "<name>".',
    ),
  triggers: z
    .array(escalationTriggerSchema)
    .max(MAX_TRIGGERS)
    .optional()
    .describe("Optional alert start points that automatically launch a run."),
  steps: z
    .array(escalationStepSchema)
    .min(1, "Escalation path must contain at least one step")
    .describe("Ordered list of escalation steps."),
});

export type EscalationPathDefinition = z.infer<
  typeof escalationPathDefinitionSchema
>;

export type NormalizedBranchCase = Omit<BranchCase, "id" | "then"> & {
  id: string;
  then: NormalizedEscalationStep[];
};

export type NormalizedEscalationStep =
  | {
      id: string;
      type: "notify";
      label?: string;
      targets: NotificationTarget[];
      urgency: "high" | "low";
      title?: string;
      message?: string;
    }
  | {
      id: string;
      type: "wait";
      label?: string;
      duration: string;
    }
  | {
      id: string;
      type: "wait_until";
      label?: string;
      workingHours: WorkingHoursRef;
      maxWait?: string;
    }
  | {
      id: string;
      type: "branch";
      label?: string;
      cases: NormalizedBranchCase[];
      else?: NormalizedEscalationStep[];
    }
  | {
      id: string;
      type: "repeat";
      label?: string;
      maxIterations: number;
      stopWhen?: Condition;
      steps: NormalizedEscalationStep[];
    }
  | {
      id: string;
      type: "end";
      label?: string;
      reason?: string;
    };

/** After `normalizeEscalationPath()`, every step, branch case, and trigger has a unique `id`. */
export type NormalizedEscalationPathDefinition = Omit<
  EscalationPathDefinition,
  "steps" | "triggers"
> & {
  triggers?: NormalizedEscalationTrigger[];
  steps: NormalizedEscalationStep[];
};

export type TriggerSourceContext = {
  id: number;
  kind: string;
  name: string;
  dedupKey: string;
  url: string | null;
  triggerId: string | null;
};

export type TriggerContext = {
  title: string;
  summary?: string | null;
  severity: string;
  attributes: Record<string, unknown>;
  source?: TriggerSourceContext | null;
  triggeredAt: string;
};

export type LiveRunState = {
  severity: string;
  liveAttributes: Record<string, unknown>;
};

export type LoopContext = {
  iteration: number; // 1-based
  maxIterations: number;
};

export type EvaluationContext = {
  trigger: TriggerContext;
  liveState: LiveRunState;
  /** Run start timestamp (ISO-8601, i.e., escalation_run.createdAt). */
  runStartedAt: string;
  now: Date;
};

export const escalationPathJsonSchema = z.toJSONSchema(
  escalationPathDefinitionSchema,
);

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

export function extractUserIds(definition: EscalationPathDefinition): number[] {
  const ids = new Set<number>();
  const visit = (steps: readonly EscalationStep[]) => {
    for (const step of steps) {
      switch (step.type) {
        case "notify":
          for (const target of step.targets) {
            if (target.type === "user") ids.add(target.userId);
          }
          break;
        case "branch":
          for (const branchCase of step.cases) visit(branchCase.then);
          if (step.else) visit(step.else);
          break;
        case "repeat":
          visit(step.steps);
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
  visit(definition.steps);
  return [...ids];
}

export function extractAlertSourceIds(
  definition: EscalationPathDefinition,
): number[] {
  const ids = new Set<number>();
  for (const trigger of definition.triggers ?? []) {
    if (trigger.type === "alert_source" && trigger.sourceIds) {
      for (const id of trigger.sourceIds) {
        ids.add(id);
      }
    }
  }
  return [...ids];
}

export function hasAlertSourceTriggers(
  definition: EscalationPathDefinition,
): boolean {
  return (definition.triggers ?? []).some((t) => t.type === "alert_source");
}
