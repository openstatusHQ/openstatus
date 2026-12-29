import {
  type Condition,
  type NormalizedBranchCase,
  type NormalizedEscalationPathDefinition,
  type NormalizedEscalationStep,
  type ValidationIssue,
  normalizeEscalationPath,
  tryParseDurationSeconds,
  validateEscalationPath,
} from "@openstatus/escalation";

export type Step = NormalizedEscalationStep;
export type StepType = Step["type"];
export type Case = NormalizedBranchCase;
export type Draft = NormalizedEscalationPathDefinition;

/** A list of steps: the root, a repeat body, a branch case or the else arm. */
export type ListRef = { parent: string | null; slot: string };

// prefixed, so a case a path names "else" or "steps" is not taken for those lists
export const caseSlot = (caseId: string) => `case:${caseId}`;
export const ROOT: ListRef = { parent: null, slot: "steps" };

/** Where a step sits, so a menu knows whether it can move or be removed. */
export type Position = { ref: ListRef; index: number; count: number };

const same = (a: ListRef, b: ListRef) =>
  a.parent === b.parent && a.slot === b.slot;

function walk(
  steps: Step[],
  ref: ListRef,
  fn: (list: Step[], ref: ListRef) => Step[],
): Step[] {
  return fn(steps, ref).map((step) => {
    if (step.type === "repeat") {
      return {
        ...step,
        steps: walk(step.steps, { parent: step.id, slot: "steps" }, fn),
      };
    }
    if (step.type === "branch") {
      return {
        ...step,
        cases: step.cases.map((c) => ({
          ...c,
          // oxlint-disable-next-line unicorn/no-thenable -- the schema's field name
          then: walk(c.then, { parent: step.id, slot: caseSlot(c.id) }, fn),
        })),
        ...(step.else
          ? { else: walk(step.else, { parent: step.id, slot: "else" }, fn) }
          : {}),
      };
    }
    return step;
  });
}

const mapSteps = (
  draft: Draft,
  fn: (list: Step[], ref: ListRef) => Step[],
): Draft => ({ ...draft, steps: walk(draft.steps, ROOT, fn) });

const uid = (prefix: string) => `${prefix}-${crypto.randomUUID().slice(0, 8)}`;

/** The first named working hours of the path; steps that need one are offered only when it exists. */
export const defaultHours = (draft: Draft): string | undefined =>
  Object.keys(draft.workingHours ?? {})[0];

export function newStep(type: StepType, draft: Draft): Step {
  const id = uid(type.replace("_", "-"));
  switch (type) {
    case "notify":
      return { id, type, urgency: "high", targets: [] };
    case "wait":
      return { id, type, duration: "5m" };
    case "wait_until":
      return {
        id,
        type,
        workingHours: defaultHours(draft) ?? "business",
        maxWait: "12h",
      };
    case "branch":
      return { id, type, cases: [newCase(draft)] };
    case "repeat":
      return {
        id,
        type,
        maxIterations: 2,
        steps: [newStep("notify", draft), newStep("wait", draft)],
      };
    case "end":
      return { id, type };
  }
}

export function newCase(draft: Draft): Case {
  const hours = defaultHours(draft);
  return {
    id: uid("case"),
    when: hours
      ? { type: "working_hours", workingHours: hours }
      : { type: "field", path: "severity", op: "in", value: ["critical"] },
    // oxlint-disable-next-line unicorn/no-thenable -- the schema's field name
    then: [newStep("notify", draft)],
  };
}

/** What a new path starts as: one notify, and working hours so every step type is on offer. */
export function starterDefinition(timezone: string, channelId: number): Draft {
  return normalizeEscalationPath({
    schemaVersion: 1,
    timezone,
    workingHours: {
      business: {
        windows: [
          {
            days: ["mon", "tue", "wed", "thu", "fri"],
            start: "09:00",
            end: "17:00",
          },
        ],
      },
    },
    steps: [
      {
        type: "notify",
        urgency: "high",
        targets: [{ type: "channel", notificationId: channelId }],
      },
    ],
  });
}

export type TriggerMode = "none" | "any" | "sources";

export const triggerMode = (draft: Draft): TriggerMode => {
  const trigger = draft.triggers?.[0];
  if (!trigger) return "none";
  return trigger.sourceIds ? "sources" : "any";
};

/** Which alert sources start the path. Keeps what else the first trigger says (kinds, a condition). */
export function setTrigger(
  draft: Draft,
  mode: TriggerMode,
  sourceIds: number[],
): Draft {
  const { triggers: _, ...rest } = draft;
  if (mode === "none") return rest;
  const [first, ...others] = draft.triggers ?? [];
  const { sourceIds: __, ...kept } = first ?? {
    id: uid("trigger"),
    type: "alert_source" as const,
  };
  return {
    ...rest,
    triggers: [
      { ...kept, ...(mode === "sources" ? { sourceIds } : {}) },
      ...others,
    ],
  };
}

export const updateStep = (
  draft: Draft,
  id: string,
  patch: (step: Step) => Step,
): Draft =>
  mapSteps(draft, (list) => list.map((s) => (s.id === id ? patch(s) : s)));

export const removeStep = (draft: Draft, id: string): Draft =>
  mapSteps(draft, (list) => list.filter((s) => s.id !== id));

export const insertStep = (
  draft: Draft,
  ref: ListRef,
  index: number,
  step: Step,
): Draft =>
  mapSteps(draft, (list, at) =>
    same(at, ref)
      ? [...list.slice(0, index), step, ...list.slice(index)]
      : list,
  );

export const moveStep = (draft: Draft, id: string, by: -1 | 1): Draft =>
  mapSteps(draft, (list) => {
    const from = list.findIndex((s) => s.id === id);
    const to = from + by;
    if (from < 0 || to < 0 || to >= list.length) return list;
    const next = [...list];
    const [moved] = next.splice(from, 1);
    if (moved) next.splice(to, 0, moved);
    return next;
  });

const updateBranch = (
  draft: Draft,
  id: string,
  patch: (step: Extract<Step, { type: "branch" }>) => Step,
) => updateStep(draft, id, (s) => (s.type === "branch" ? patch(s) : s));

export const updateCase = (
  draft: Draft,
  branchId: string,
  caseId: string,
  when: Condition,
): Draft =>
  updateBranch(draft, branchId, (s) => ({
    ...s,
    cases: s.cases.map((c) => (c.id === caseId ? { ...c, when } : c)),
  }));

export const addCase = (draft: Draft, branchId: string): Draft =>
  updateBranch(draft, branchId, (s) => ({
    ...s,
    cases: [...s.cases, newCase(draft)],
  }));

export const removeCase = (
  draft: Draft,
  branchId: string,
  caseId: string,
): Draft =>
  updateBranch(draft, branchId, (s) => ({
    ...s,
    cases: s.cases.filter((c) => c.id !== caseId),
  }));

export const setElse = (draft: Draft, branchId: string, on: boolean): Draft =>
  updateBranch(draft, branchId, (s) => {
    const { else: _, ...rest } = s;
    return on ? { ...rest, else: [newStep("notify", draft)] } : rest;
  });

export type Offset = { seconds: number; approx: boolean };

// Time since the trigger at which a step starts if nobody acknowledges. A
// branch takes its slowest arm and a repeat all its rounds, so both are an
// upper bound from there on.
/** Sets when each step starts; a step the path ends before gets no time. */
function offsets(
  steps: Step[],
  start: Offset,
  out: Map<string, Offset>,
): Offset | null {
  let cur = start;
  for (const step of steps) {
    out.set(step.id, cur);
    const from = cur;
    if (step.type === "end") return null;
    if (step.type === "wait") {
      cur = {
        ...cur,
        seconds: cur.seconds + (tryParseDurationSeconds(step.duration) ?? 0),
      };
    } else if (step.type === "wait_until") {
      cur = {
        seconds:
          cur.seconds + (tryParseDurationSeconds(step.maxWait ?? "7d") ?? 0),
        approx: true,
      };
    } else if (step.type === "branch") {
      const ends = [
        ...step.cases.map((c) => offsets(c.then, from, out)),
        step.else ? offsets(step.else, from, out) : from,
      ].filter((end) => end !== null);
      if (ends.length === 0) return null;
      const seconds = Math.max(...ends.map((e) => e.seconds));
      cur = {
        seconds,
        approx:
          cur.approx || ends.some((e) => e.approx || e.seconds !== seconds),
      };
    } else if (step.type === "repeat") {
      const end = offsets(step.steps, cur, out);
      if (end) {
        cur = {
          seconds:
            cur.seconds + (end.seconds - cur.seconds) * step.maxIterations,
          approx: true,
        };
      } else if (step.stopWhen) {
        // the rounds end the run, so the only way on is to skip them
        cur = { ...cur, approx: true };
      } else {
        return null;
      }
    }
  }
  return cur;
}

export function stepOffsets(draft: Draft) {
  const out = new Map<string, Offset>();
  offsets(draft.steps, { seconds: 0, approx: false }, out);
  return out;
}

export type Issue = ValidationIssue & { severity: "error" | "warning" };

/** The engine's findings, errors first, each with the step it is about. */
export function draftIssues(draft: Draft): Issue[] {
  const result = validateEscalationPath(draft);
  return [
    ...result.errors.map((issue) => ({ ...issue, severity: "error" as const })),
    ...result.warnings.map((issue) => ({
      ...issue,
      severity: "warning" as const,
    })),
  ];
}
