import {
  type Condition,
  formatDurationSeconds,
  tryParseDurationSeconds,
} from "@openstatus/escalation";

import type { Draft, Issue, Offset, Step } from "./draft";

function list(words: string[]) {
  if (words.length <= 1) return words.join("");
  return `${words.slice(0, -1).join(", ")} or ${words.at(-1)}`;
}

// "(a or b) and c" and "a or (b and c)" must not read the same
const grouped = (condition: Condition) =>
  condition.type === "all" || condition.type === "any"
    ? `(${conditionText(condition)})`
    : conditionText(condition);

export function conditionText(condition: Condition): string {
  switch (condition.type) {
    case "all":
      return condition.conditions.map(grouped).join(" and ");
    case "any":
      return condition.conditions.map(grouped).join(" or ");
    case "not":
      return condition.condition.type === "working_hours"
        ? conditionText(condition.condition).replace("during", "outside")
        : `not (${conditionText(condition.condition)})`;
    case "working_hours":
      return typeof condition.workingHours === "string"
        ? `during ${condition.workingHours} hours`
        : "during custom hours";
    case "field": {
      const value = Array.isArray(condition.value)
        ? list(condition.value.map(String))
        : String(condition.value ?? "");
      if (condition.op === "in" || condition.op === "eq")
        return `${condition.path} is ${value}`;
      return `${condition.path} ${condition.op.replace("_", " ")} ${value}`.trim();
    }
    case "schedule":
      return `schedule #${condition.scheduleId} ${condition.predicate.replace("_", " ")}`;
  }
}

/** "5m", "1h30m": the engine's own spelling, whatever the path was saved with. */
export const durationText = (value: string | undefined) => {
  const seconds = value ? tryParseDurationSeconds(value) : null;
  return seconds ? formatDurationSeconds(seconds) : "?";
};

export const hoursName = (step: Extract<Step, { type: "wait_until" }>) =>
  typeof step.workingHours === "string" ? step.workingHours : "custom";

export const channelIds = (step: Extract<Step, { type: "notify" }>) =>
  step.targets.flatMap((t) => (t.type === "channel" ? [t.notificationId] : []));

/** The step in one sentence: a tooltip, a row in a list. */
export function stepText(
  step: Step,
  channelName: (id: number) => string,
): string {
  switch (step.type) {
    case "notify": {
      const [first, ...rest] = channelIds(step);
      return [
        "Notify ",
        first === undefined ? "nobody yet" : channelName(first),
        rest.length > 0 ? ` and ${rest.length} more` : "",
        step.urgency === "low" ? ", low urgency" : "",
      ].join("");
    }
    case "wait":
      return `Wait ${durationText(step.duration)} for an acknowledgement`;
    case "wait_until":
      return `Wait until ${hoursName(step)} hours, at most ${durationText(step.maxWait ?? "7d")}`;
    case "branch":
      return `Branch on ${step.cases.length} ${step.cases.length === 1 ? "condition" : "conditions"}`;
    case "repeat":
      return `Repeat up to ${step.maxIterations} ${step.maxIterations === 1 ? "time" : "times"}`;
    case "end":
      return `End the path${step.reason ? `: ${step.reason}` : ""}`;
  }
}

const SUMMARY_STEPS = 4;

/**
 * The path at a glance, for a row in a list: its first steps in a word or two
 * each, in order. What a step count cannot say: who is notified, and how long
 * before the next.
 */
export function pathSummary(
  draft: Draft,
  channelName: (id: number) => string,
): string {
  const word = (step: Step): string => {
    switch (step.type) {
      case "notify": {
        const [first, ...rest] = channelIds(step);
        return first === undefined
          ? "notify nobody yet"
          : `notify ${channelName(first)}${rest.length > 0 ? ` +${rest.length}` : ""}`;
      }
      case "wait":
        return `wait ${durationText(step.duration)}`;
      case "wait_until":
        return `until ${hoursName(step)} hours`;
      case "branch": {
        // a path that is one branch would otherwise say nothing: its first
        // condition and where each side begins
        const [first, ...rest] = step.cases;
        const side = (steps: Step[] | undefined) =>
          steps?.[0] ? word(steps[0]) : "carry on";
        return [
          `if ${conditionText(first.when)}: ${side(first.then)}`,
          rest.length > 0 ? ` (+${rest.length})` : "",
          `, else ${side(step.else)}`,
        ].join("");
      }
      case "repeat":
        return `repeat ×${step.maxIterations}`;
      case "end":
        return "end";
    }
  };
  const words = draft.steps.slice(0, SUMMARY_STEPS).map(word);
  const more = draft.steps.length - words.length;
  const text = [...words, ...(more > 0 ? [`${more} more`] : [])].join(" → ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** The paths an alert from this source starts: those that name it, and those that take any source. */
export const startedBy = <T extends { definition: Draft }>(
  sourceId: number,
  paths: T[],
): T[] =>
  paths.filter(({ definition }) => {
    const trigger = definition.triggers?.[0];
    return trigger
      ? !trigger.sourceIds || trigger.sourceIds.includes(sourceId)
      : false;
  });

export const offsetText = (offset: Offset) =>
  offset.seconds === 0 ? "0m" : `+${formatDurationSeconds(offset.seconds)}`;

export const offsetMeaning = (offset: Offset) =>
  offset.approx
    ? "Starts at the latest this long after the trigger"
    : "Starts this long after the trigger";

// The engine words its findings for an API caller ("steps[3] repeat body…").
// A code it adds later falls back to that wording.
const ISSUE_TEXT: Record<string, string> = {
  empty_targets: "Pick at least one channel to notify.",
  empty_steps: "Add at least one step.",
  empty_repeat_steps: "Add a step to repeat.",
  empty_cases: "Add at least one condition.",
  empty_case_then: "Add a step for this condition.",
  empty_condition_group: "A group of conditions is empty.",
  invalid_duration: "Enter a duration, such as 5 minutes.",
  invalid_repeat_max_iterations: "Repeat between 1 and 20 times.",
  repeat_missing_guaranteed_wait:
    "Every round needs a wait, or it would notify again at once.",
  unreachable_step: "Never runs: the path ends before it.",
  unknown_working_hours: "These working hours no longer exist on the path.",
  missing_timezone: "The path needs a timezone for its working hours.",
  invalid_timezone: "The timezone is not a known one.",
  empty_windows: "Working hours need at least one window.",
  empty_window_days: "A working-hours window needs at least one weekday.",
  invalid_clock_time: "A working-hours time is not a 24-hour time like 09:00.",
  invalid_window: "A working-hours window starts and ends at the same time.",
  invalid_working_hours_key:
    "A working-hours name has characters it cannot have.",
  deferred_target_type:
    "Users and schedules are not notified yet; they are skipped.",
  deferred_condition_type: "Schedule conditions are not evaluated yet.",
  unknown_severity_literal:
    "A condition names a severity that alerts do not have.",
  numeric_op_on_severity: "Severity cannot be compared as a number.",
  invalid_field_operator_value:
    "A condition compares against a value its operator cannot take.",
  loop_path_out_of_scope:
    "A condition reads the repeat round outside a repeat.",
  duplicate_id: "Two steps share an id.",
  invalid_id: "A step id has characters it cannot have.",
  invalid_path_root: "A condition reads a field alerts do not have.",
  duplicate_trigger_id: "Two triggers share an id.",
  invalid_trigger_id: "A trigger id has characters it cannot have.",
  invalid_trigger_path:
    "The trigger condition reads a field alerts do not have.",
  duplicate_trigger_source_id: "The trigger lists a source twice.",
  duplicate_trigger_source_kind: "The trigger lists a source kind twice.",
  max_triggers_exceeded: "The path has too many triggers.",
  max_depth_exceeded: "Steps are nested too deep.",
  max_nodes_exceeded: "The path has too many steps.",
};

export const issueText = (issue: Pick<Issue, "code" | "message">) =>
  ISSUE_TEXT[issue.code] ?? issue.message;

/** What starts the path, in a few words. */
export function triggerText(draft: Draft, sourceName: (id: number) => string) {
  const trigger = draft.triggers?.[0];
  if (!trigger) return "Not started by alerts";
  const [first, ...rest] = trigger.sourceIds ?? [];
  const from =
    first === undefined
      ? "Any source"
      : rest.length === 0
        ? sourceName(first)
        : `${trigger.sourceIds?.length} sources`;
  return trigger.where ? `${from}, ${conditionText(trigger.where)}` : from;
}

/** Findings as a list shows them: a key, the severity and the sentence. */
export const issueItems = (issues: Issue[] | undefined) =>
  (issues ?? []).map((issue) => ({
    key: issue.code + issue.message,
    severity: issue.severity,
    text: issueText(issue),
  }));
