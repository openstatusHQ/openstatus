import type { NotificationProvider } from "@openstatus/db/src/schema";
import {
  type Condition,
  type NormalizedBranchCase,
  type NormalizedEscalationPathDefinition,
  type NormalizedEscalationStep,
  type ValidationIssue,
  KNOWN_SEVERITIES,
  WEEKDAYS,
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

export type Hours = NonNullable<Draft["workingHours"]>[string];
export type HoursWindow = Hours["windows"][number];

/** The name a path's first working hours get. */
export const HOURS_NAME = "business";

const officeHours = (): Hours => ({
  windows: [
    { days: ["mon", "tue", "wed", "thu", "fri"], start: "09:00", end: "17:00" },
  ],
});

/** The first named working hours of the path. */
export const defaultHours = (draft: Draft): string | undefined =>
  Object.keys(draft.workingHours ?? {})[0];

/** The path with hours under `name`: its own, or Mon-Fri 09:00-17:00 added. */
export const withHours = (draft: Draft, name: string): Draft =>
  draft.workingHours && Object.hasOwn(draft.workingHours, name)
    ? draft
    : {
        ...draft,
        workingHours: {
          ...draft.workingHours,
          [name]: {
            // a path without a timezone would fail on hours that have none
            ...(draft.timezone
              ? {}
              : { timezone: Intl.DateTimeFormat().resolvedOptions().timeZone }),
            ...officeHours(),
          },
        },
      };

const hoursRef = (condition: Condition): string | undefined => {
  const inner = condition.type === "not" ? condition.condition : condition;
  return inner.type === "working_hours" &&
    typeof inner.workingHours === "string"
    ? inner.workingHours
    : undefined;
};

/**
 * One window of named hours, changed. A change the engine would refuse to
 * read (no day left, a cleared time) is dropped; the same start and end is
 * kept and reported, so a time can be typed through it.
 */
export function setHoursWindow(
  draft: Draft,
  name: string,
  index: number,
  patch: Partial<HoursWindow>,
): Draft {
  const hours = draft.workingHours?.[name];
  const current = hours?.windows[index];
  if (!hours || !current) return draft;
  const next = { ...current, ...patch };
  if (next.days.length === 0 || !next.start || !next.end) return draft;
  return {
    ...draft,
    workingHours: {
      ...draft.workingHours,
      [name]: {
        ...hours,
        windows: hours.windows.map((w, i) => (i === index ? next : w)),
      },
    },
  };
}

const withWindows = (draft: Draft, name: string, windows: HoursWindow[]) => {
  const hours = draft.workingHours?.[name];
  if (!hours) return draft;
  return {
    ...draft,
    workingHours: { ...draft.workingHours, [name]: { ...hours, windows } },
  };
};

/** The zone named hours are read in: their own where they have one, else the path's. */
export function setHoursTimezone(
  draft: Draft,
  name: string,
  timezone: string,
): Draft {
  const hours = draft.workingHours?.[name];
  if (!hours?.timezone) return { ...draft, timezone };
  return {
    ...draft,
    workingHours: { ...draft.workingHours, [name]: { ...hours, timezone } },
  };
}

/** One more window on named hours: the days no window has yet, or the weekend. */
export function addHoursWindow(draft: Draft, name: string): Draft {
  const windows = draft.workingHours?.[name]?.windows;
  if (!windows) return draft;
  const free = WEEKDAYS.filter((d) => !windows.some((w) => w.days.includes(d)));
  return withWindows(draft, name, [
    ...windows,
    {
      days: free.length > 0 ? free : ["sat", "sun"],
      start: "09:00",
      end: "17:00",
    },
  ]);
}

/** A window taken off named hours. The last one stays: hours need a window. */
export function removeHoursWindow(
  draft: Draft,
  name: string,
  index: number,
): Draft {
  const windows = draft.workingHours?.[name]?.windows;
  if (!windows || windows.length < 2) return draft;
  return withWindows(
    draft,
    name,
    windows.filter((_, i) => i !== index),
  );
}

/** The channel targets of the first notify step, in reading order. */
function firstChannels(draft: Draft) {
  let found: Extract<Step, { type: "notify" }>["targets"] | undefined;
  walk(draft.steps, ROOT, (list) => {
    for (const s of list) {
      if (!found && s.type === "notify") {
        const channels = s.targets.filter((t) => t.type === "channel");
        if (channels.length > 0) found = channels;
      }
    }
    return list;
  });
  return found ?? [];
}

export function newStep(type: StepType, draft: Draft): Step {
  const id = uid(type.replace("_", "-"));
  switch (type) {
    case "notify":
      // starts on the channels the path already notifies, not on an error
      return { id, type, urgency: "high", targets: firstChannels(draft) };
    case "wait":
      return { id, type, duration: "5m" };
    case "wait_until":
      return {
        id,
        type,
        workingHours: defaultHours(draft) ?? HOURS_NAME,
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

/** The severities of a plain "severity is one of" condition; undefined for any other. */
export function severitiesOf(condition: Condition): string[] | undefined {
  if (
    condition.type !== "field" ||
    condition.path !== "severity" ||
    condition.op !== "in" ||
    condition.caseInsensitive ||
    !Array.isArray(condition.value)
  ) {
    return undefined;
  }
  return condition.value.map(String);
}

const sameCondition = (a: Condition, b: Condition) =>
  JSON.stringify(a) === JSON.stringify(b);

/**
 * Whether the conditions before it leave `when` nothing to match: it repeats
 * one of them, or every severity it names is already named. Only what can be
 * told without evaluating; a custom condition is never said to be covered.
 */
function covered(when: Condition, earlier: Condition[]) {
  if (earlier.some((e) => sameCondition(e, when))) return true;
  const severities = severitiesOf(when);
  if (!severities) return false;
  const taken = new Set(earlier.flatMap((e) => severitiesOf(e) ?? []));
  return severities.every((s) => taken.has(s));
}

/** A condition the cases before it do not already match: a new case must be able to run. */
function freeCondition(draft: Draft, earlier: Condition[]): Condition {
  const hours = defaultHours(draft);
  const options: Condition[] = [
    ...(hours
      ? [{ type: "working_hours", workingHours: hours } satisfies Condition]
      : []),
    ...KNOWN_SEVERITIES.map(
      (severity) =>
        ({
          type: "field",
          path: "severity",
          op: "in",
          value: [severity],
        }) satisfies Condition,
    ),
  ];
  // all taken: the first, which the warning then explains
  return options.find((option) => !covered(option, earlier)) ?? options[0];
}

export function newCase(draft: Draft, earlier: Case[] = []): Case {
  return {
    id: uid("case"),
    when: freeCondition(
      draft,
      earlier.map((c) => c.when),
    ),
    // oxlint-disable-next-line unicorn/no-thenable -- the schema's field name
    then: [newStep("notify", draft)],
  };
}

export const TEMPLATE_IDS = [
  "escalate",
  "hours",
  "severity",
  "repeat",
  "once",
] as const;
export type TemplateId = (typeof TEMPLATE_IDS)[number];

/**
 * How hard a channel is to miss. A template asks for a kind, never a
 * provider, so it works with whatever channels a workspace has.
 */
export type ChannelKind = "quiet" | "loud";

/** Chat and mail are read when someone looks; the rest ring a phone. */
export const CHANNEL_KIND: Record<NotificationProvider, ChannelKind> = {
  discord: "quiet",
  email: "quiet",
  "google-chat": "quiet",
  "ms-teams": "quiet",
  slack: "quiet",
  telegram: "quiet",
  webhook: "quiet",
  "grafana-oncall": "loud",
  ntfy: "loud",
  opsgenie: "loud",
  pagerduty: "loud",
  sms: "loud",
  whatsapp: "loud",
};

/** A channel a template asks for: what it is for, and the kind that suits it. */
export type TemplateSlot = { label: string; kind?: ChannelKind };

/** What a new path can start as. The first is the default. */
export const TEMPLATES: Record<
  TemplateId,
  { label: string; hint: string; slots: TemplateSlot[] }
> = {
  escalate: {
    label: "Escalate if unacknowledged",
    hint: "Notify one channel, wait 5 minutes for an acknowledgement, then notify another.",
    slots: [
      { label: "Notify first", kind: "quiet" },
      { label: "If nobody acknowledges", kind: "loud" },
    ],
  },
  hours: {
    label: "Route by working hours",
    hint: "One channel during working hours, another outside them.",
    slots: [
      { label: "During working hours", kind: "quiet" },
      { label: "Outside working hours", kind: "loud" },
    ],
  },
  severity: {
    label: "Route by severity",
    hint: "Critical alerts go to one channel, the rest to another.",
    slots: [
      { label: "Critical alerts", kind: "loud" },
      { label: "Everything else", kind: "quiet" },
    ],
  },
  repeat: {
    label: "Notify until acknowledged",
    hint: "Notify every 5 minutes, up to 3 times.",
    slots: [{ label: "Channel" }],
  },
  once: {
    label: "Notify once",
    hint: "Send the alert and stop.",
    slots: [{ label: "Channel" }],
  },
};

/**
 * The channel each slot of a template starts on: one of its kind, else one
 * no earlier slot took, else the first. A workspace without the kind
 * still gets a path that notifies, and can change the channel.
 */
export function slotChannels<
  T extends { id: number; provider: NotificationProvider },
>(template: TemplateId, channels: T[]): (T | undefined)[] {
  const taken: T[] = [];
  return TEMPLATES[template].slots.map((slot) => {
    const fits = (c: T) => slot.kind && CHANNEL_KIND[c.provider] === slot.kind;
    const free = (c: T) => !taken.includes(c);
    const channel =
      channels.find((c) => fits(c) && free(c)) ??
      channels.find(fits) ??
      channels.find(free) ??
      channels[0];
    if (channel) taken.push(channel);
    return channel;
  });
}

/**
 * A new path from a template, with one channel per slot of the template; a
 * slot left out takes the first. Every notify step has a channel, since the
 * engine rejects a step that notifies nobody.
 */
export function templateDefinition(
  template: TemplateId,
  timezone: string,
  channelIds: [number, ...number[]],
): Draft {
  const notify = (slot: number) => ({
    type: "notify" as const,
    urgency: "high" as const,
    targets: [
      {
        type: "channel" as const,
        notificationId: channelIds[slot] ?? channelIds[0],
      },
    ],
  });
  const wait = { type: "wait" as const, duration: "5m" };
  const steps = {
    once: [notify(0)],
    escalate: [notify(0), wait, notify(1)],
    repeat: [
      { type: "repeat" as const, maxIterations: 3, steps: [notify(0), wait] },
    ],
    hours: [
      {
        type: "branch" as const,
        cases: [
          {
            when: {
              type: "working_hours" as const,
              workingHours: HOURS_NAME,
            },
            // oxlint-disable-next-line unicorn/no-thenable -- the schema's field name
            then: [notify(0)],
          },
        ],
        else: [notify(1)],
      },
    ],
    severity: [
      {
        type: "branch" as const,
        cases: [
          {
            when: {
              type: "field" as const,
              path: "severity",
              op: "in" as const,
              value: ["critical"],
            },
            // oxlint-disable-next-line unicorn/no-thenable -- the schema's field name
            then: [notify(0)],
          },
        ],
        else: [notify(1)],
      },
    ],
  }[template];
  return normalizeEscalationPath({
    schemaVersion: 1,
    timezone,
    // the other templates get hours when a step first asks for them
    ...(template === "hours"
      ? { workingHours: { [HOURS_NAME]: officeHours() } }
      : {}),
    // any alert starts it: the path is created disabled, so nothing pages yet
    triggers: [{ id: "any-alert", type: "alert_source" }],
    steps,
  });
}

/** Whether the path uses what the editor keeps behind "Advanced". */
export function usesAdvanced(draft: Draft): boolean {
  let found = false;
  walk(draft.steps, ROOT, (list) => {
    if (
      list.some(
        (s) =>
          (s.type !== "notify" && s.type !== "wait") ||
          (s.type === "notify" && s.urgency !== "high"),
      )
    ) {
      found = true;
    }
    return list;
  });
  return found;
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
  mapSteps(
    // a wait for working hours brings the hours it names
    step.type === "wait_until" && typeof step.workingHours === "string"
      ? withHours(draft, step.workingHours)
      : draft,
    (list, at) =>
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
): Draft => {
  const name = hoursRef(when);
  // a condition on working hours brings the hours it names
  return updateBranch(name ? withHours(draft, name) : draft, branchId, (s) => ({
    ...s,
    cases: s.cases.map((c) => (c.id === caseId ? { ...c, when } : c)),
  }));
};

export const addCase = (draft: Draft, branchId: string): Draft =>
  updateBranch(draft, branchId, (s) => ({
    ...s,
    cases: [...s.cases, newCase(draft, s.cases)],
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

/** Cases that can never run because the ones before them match first. */
function shadowedCases(steps: Step[]): Issue[] {
  return steps.flatMap((step): Issue[] => {
    if (step.type === "repeat") return shadowedCases(step.steps);
    if (step.type !== "branch") return [];
    return [
      ...step.cases.flatMap((c, i): Issue[] => [
        ...(covered(
          c.when,
          step.cases.slice(0, i).map((e) => e.when),
        )
          ? [
              {
                code: "case_shadowed",
                message: "Never runs: a condition before it already matches.",
                nodeId: c.id,
                severity: "warning" as const,
              },
            ]
          : []),
        ...shadowedCases(c.then),
      ]),
      ...shadowedCases(step.else ?? []),
    ];
  });
}

/** The engine's findings, errors first, each with the step it is about. */
export function draftIssues(draft: Draft): Issue[] {
  const result = validateEscalationPath(draft);
  return [
    ...result.errors.map((issue) => ({ ...issue, severity: "error" as const })),
    ...result.warnings.map((issue) => ({
      ...issue,
      severity: "warning" as const,
    })),
    ...shadowedCases(draft.steps),
  ];
}
