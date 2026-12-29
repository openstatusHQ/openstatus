import { assertNever } from "./errors";
import { normalizeEscalationPath } from "./normalize";
import { hasOwn } from "./path";
import type {
  Condition,
  EscalationPathDefinition,
  NormalizedEscalationStep,
  NotificationTarget,
  Weekday,
  WorkingHoursDefinition,
  WorkingHoursRef,
} from "./schema";
import { WEEKDAYS, tryParseDurationSeconds } from "./time";

export type EscalationDescribeLabels = {
  title?: string;
  channels?: Record<number, { name: string; provider: string }>;
  alertSources?: Record<number, { name: string; kind: string }>;
  schedules?: Record<number, { name: string }>;
  users?: Record<number, { name: string }>;
};

export type RunEventLike = {
  type: string;
  nodeId: string | null;
  summary: string;
  createdAt: Date | string;
};

export type EscalationGraphNode = {
  id: string;
  type: NormalizedEscalationStep["type"];
  label: string;
  depth: number;
  parentId: string | null;
  edgeLabel?: string;
  conditionSummary?: string;
};

export type EscalationGraphEdge = {
  from: string;
  to: string;
  edgeLabel?: string;
  conditionSummary?: string;
};

export type EscalationGraph = {
  nodes: EscalationGraphNode[];
  edges: EscalationGraphEdge[];
};

const WEEKDAY_LABEL: Record<Weekday, string> = {
  mon: "Mon",
  tue: "Tue",
  wed: "Wed",
  thu: "Thu",
  fri: "Fri",
  sat: "Sat",
  sun: "Sun",
};

function formatDays(days: readonly Weekday[]): string {
  const indices = [...new Set(days.map((d) => WEEKDAYS.indexOf(d)))]
    .filter((i) => i >= 0)
    .sort((a, b) => a - b);
  if (indices.length === 0) return "";
  const first = indices[0];
  if (first === undefined) return "";
  const labelFor = (index: number): string => {
    const day = WEEKDAYS[index];
    return day ? WEEKDAY_LABEL[day] : "";
  };
  const ranges: string[] = [];
  let start = first;
  let end = first;
  for (let i = 1; i < indices.length; i += 1) {
    const idx = indices[i];
    if (idx === undefined) continue;
    if (idx === end + 1) {
      end = idx;
    } else {
      ranges.push(
        start === end ? labelFor(start) : `${labelFor(start)}–${labelFor(end)}`,
      );
      start = idx;
      end = idx;
    }
  }
  ranges.push(
    start === end ? labelFor(start) : `${labelFor(start)}–${labelFor(end)}`,
  );
  return ranges.join(", ");
}

function formatWorkingHoursDef(
  wh: WorkingHoursDefinition,
  rootTimezone?: string,
): string {
  const windows = wh.windows
    .map((w) => `${formatDays(w.days)} ${w.start}–${w.end}`)
    .join(", ");
  const tz = wh.timezone ?? rootTimezone;
  return tz ? `${windows} (${tz})` : windows;
}

function formatWorkingHoursRef(
  ref: WorkingHoursRef,
  definition: EscalationPathDefinition,
): string {
  if (typeof ref === "string") {
    const wh =
      definition.workingHours && hasOwn(definition.workingHours, ref)
        ? definition.workingHours[ref]
        : undefined;
    if (wh) {
      return `working hours \`${ref}\`: ${formatWorkingHoursDef(wh, definition.timezone)}`;
    }
    return `working hours \`${ref}\` (unresolved)`;
  }
  return `working hours (${formatWorkingHoursDef(ref, definition.timezone)})`;
}

function formatDurationWithSeconds(duration: string): string {
  const seconds = tryParseDurationSeconds(duration);
  if (seconds === null) return duration;
  return `${duration} (${seconds.toLocaleString("en-US")}s)`;
}

function formatTarget(
  target: NotificationTarget,
  labels: EscalationDescribeLabels,
): string {
  switch (target.type) {
    case "channel": {
      const info = labels.channels?.[target.notificationId];
      if (info) {
        return `${info.name} (${info.provider}, #${target.notificationId})`;
      }
      return `channel #${target.notificationId}`;
    }
    case "user": {
      const info = labels.users?.[target.userId];
      const name = info
        ? `**${info.name}** (#${target.userId})`
        : `user #${target.userId}`;
      const method = target.method ?? "push";
      const deferred = method === "push" ? "" : " *(deferred in v1)*";
      return `${name} (${method})${deferred}`;
    }
    case "schedule": {
      const info = labels.schedules?.[target.scheduleId];
      const name = info
        ? `schedule **${info.name}** (#${target.scheduleId})`
        : `schedule #${target.scheduleId}`;
      const layer = target.layer ? ` (${target.layer})` : "";
      return `${name}${layer} *(deferred in v1)*`;
    }
    default:
      assertNever(target, "Unknown notification target type");
  }
}

function formatCondition(
  condition: Condition,
  definition: EscalationPathDefinition,
  labels: EscalationDescribeLabels,
): string {
  switch (condition.type) {
    case "all":
      return `all of (${condition.conditions.map((c) => formatCondition(c, definition, labels)).join("; ")})`;
    case "any":
      return `any of (${condition.conditions.map((c) => formatCondition(c, definition, labels)).join("; ")})`;
    case "not":
      return `not (${formatCondition(condition.condition, definition, labels)})`;
    case "working_hours":
      return formatWorkingHoursRef(condition.workingHours, definition);
    case "field": {
      const ci = condition.caseInsensitive ? " (case-insensitive)" : "";
      const val = JSON.stringify(condition.value);
      switch (condition.op) {
        case "exists":
          return `\`${condition.path}\` exists`;
        case "not_exists":
          return `\`${condition.path}\` does not exist`;
        case "eq":
          return `\`${condition.path}\` == \`${val}\`${ci}`;
        case "not_eq":
          return `\`${condition.path}\` exists and != \`${val}\`${ci}`;
        case "in":
          return `\`${condition.path}\` in \`${val}\`${ci}`;
        case "not_in":
          return `\`${condition.path}\` exists and not in \`${val}\`${ci}`;
        case "contains":
          return `\`${condition.path}\` contains \`${val}\`${ci}`;
        case "not_contains":
          return `\`${condition.path}\` exists and does not contain \`${val}\`${ci}`;
        case "starts_with":
          return `\`${condition.path}\` starts with \`${val}\`${ci}`;
        case "ends_with":
          return `\`${condition.path}\` ends with \`${val}\`${ci}`;
        case "gt":
          return `\`${condition.path}\` > \`${val}\``;
        case "gte":
          return `\`${condition.path}\` >= \`${val}\``;
        case "lt":
          return `\`${condition.path}\` < \`${val}\``;
        case "lte":
          return `\`${condition.path}\` <= \`${val}\``;
        default:
          assertNever(condition.op, "Unknown field operator");
      }
    }
    case "schedule": {
      const info = labels.schedules?.[condition.scheduleId];
      const name = info
        ? `schedule **${info.name}** (#${condition.scheduleId})`
        : `schedule #${condition.scheduleId}`;
      const pred =
        condition.predicate === "has_oncall"
          ? "has someone on-call"
          : condition.predicate === "no_oncall"
            ? "has no one on-call"
            : "has an active override";
      const stubOutcome =
        condition.predicate === "no_oncall" ? "always true" : "always false";
      return `${name} ${pred} *(stubbed in v1 — ${stubOutcome})*`;
    }
    default:
      assertNever(condition, "Unknown condition type");
  }
}

function renderStepsMarkdown(
  steps: readonly NormalizedEscalationStep[],
  definition: EscalationPathDefinition,
  labels: EscalationDescribeLabels,
  indent: string,
  lines: string[],
): void {
  steps.forEach((step, index) => {
    const num = `${index + 1}.`;
    switch (step.type) {
      case "notify": {
        const heading = step.label ?? "Notify";
        const targets = step.targets
          .map((t) => formatTarget(t, labels))
          .join(", ");
        const extras: string[] = [];
        if (step.title) extras.push(`title: \`${step.title}\``);
        if (step.message) extras.push(`\`${step.message}\``);
        const suffix = extras.length > 0 ? ` (${extras.join(", ")})` : "";
        lines.push(
          `${indent}${num} **${heading}** (\`${step.id}\`) — ${step.urgency} urgency → ${targets}${suffix}`,
        );
        break;
      }
      case "wait": {
        const duration = formatDurationWithSeconds(step.duration);
        const heading = step.label
          ? `**${step.label}** — Wait ${duration}`
          : `**Wait ${duration}**`;
        lines.push(`${indent}${num} ${heading} (\`${step.id}\`)`);
        break;
      }
      case "wait_until": {
        const whLabel =
          typeof step.workingHours === "string"
            ? `working hours \`${step.workingHours}\``
            : formatWorkingHoursRef(step.workingHours, definition);
        const maxWait = step.maxWait ?? "7d";
        const maxSeconds = tryParseDurationSeconds(maxWait);
        const maxNote =
          maxSeconds !== null
            ? `max ${maxWait} / ${maxSeconds.toLocaleString("en-US")}s, then continues`
            : `max ${maxWait}, then continues`;
        lines.push(
          `${indent}${num} **Wait until** ${whLabel} (${maxNote}) (\`${step.id}\`)`,
        );
        break;
      }
      case "branch": {
        const heading = step.label ?? "Branch";
        lines.push(`${indent}${num} **${heading}** (\`${step.id}\`):`);
        const childIndent = `${indent}   `;
        for (const branchCase of step.cases) {
          lines.push(
            `${childIndent}- **When** ${formatCondition(branchCase.when, definition, labels)}:`,
          );
          renderStepsMarkdown(
            branchCase.then,
            definition,
            labels,
            `${childIndent}  `,
            lines,
          );
        }
        if (step.else && step.else.length > 0) {
          lines.push(`${childIndent}- **Else**:`);
          renderStepsMarkdown(
            step.else,
            definition,
            labels,
            `${childIndent}  `,
            lines,
          );
        }
        break;
      }
      case "repeat": {
        const stopNote = step.stopWhen
          ? ` stop when ${formatCondition(step.stopWhen, definition, labels)}`
          : "";
        lines.push(
          `${indent}${num} **Repeat up to ${step.maxIterations}×** (\`${step.id}\`)${stopNote}:`,
        );
        renderStepsMarkdown(
          step.steps,
          definition,
          labels,
          `${indent}   `,
          lines,
        );
        break;
      }
      case "end": {
        const reason = step.reason ? ` — ${step.reason}` : "";
        lines.push(`${indent}${num} **End** (\`${step.id}\`)${reason}`);
        break;
      }
      default:
        assertNever(step, "Unknown normalized step type");
    }
  });
}

/**
 * Renders a deterministic Markdown outline of an escalation path. Normalizes
 * internally so every step and branch case displays a stable ID.
 */
export function describeEscalationPath(
  definition: EscalationPathDefinition,
  labels: EscalationDescribeLabels = {},
): string {
  const normalized = normalizeEscalationPath(definition);
  const lines: string[] = [];

  if (labels.title) {
    lines.push(`# ${labels.title}`);
  }
  if (normalized.timezone) {
    lines.push(`Default timezone: \`${normalized.timezone}\``);
  }
  if (
    normalized.workingHours &&
    Object.keys(normalized.workingHours).length > 0
  ) {
    lines.push("Working hours:");
    for (const [key, wh] of Object.entries(normalized.workingHours)) {
      lines.push(
        `- \`${key}\`: ${formatWorkingHoursDef(wh, normalized.timezone)}`,
      );
    }
  }
  if (normalized.triggers && normalized.triggers.length > 0) {
    if (lines.length > 0) {
      lines.push("");
    }
    lines.push("## Triggers");
    for (const trigger of normalized.triggers) {
      const name = trigger.label ?? trigger.id;
      const filters: string[] = [];
      if (trigger.sourceIds && trigger.sourceIds.length > 0) {
        const rendered = trigger.sourceIds.map((id) => {
          const info = labels.alertSources?.[id];
          return info ? `${info.name} (${info.kind}, #${id})` : `source #${id}`;
        });
        filters.push(`sources: ${rendered.join(", ")}`);
      }
      if (trigger.sourceKinds && trigger.sourceKinds.length > 0) {
        filters.push(
          `kinds: ${trigger.sourceKinds.map((k) => `\`${k}\``).join(", ")}`,
        );
      }
      const selector =
        filters.length > 0 ? filters.join(" and ") : "any alert source";
      const wherePart = trigger.where
        ? ` when ${formatCondition(trigger.where, normalized, labels)}`
        : "";
      lines.push(`- **${name}** (\`${trigger.id}\`): ${selector}${wherePart}`);
    }
  }
  if (lines.length > 0) {
    lines.push("");
  }

  renderStepsMarkdown(normalized.steps, normalized, labels, "", lines);
  return lines.join("\n");
}

/**
 * Renders `escalation_run_event[]` rows into a concise chronological Markdown
 * timeline explaining why branches matched, what fired, and why the run stopped.
 */
export function explainRunTrace(events: readonly RunEventLike[]): string {
  if (events.length === 0) return "_No events recorded._";
  return events
    .map((event) => {
      const ts =
        event.createdAt instanceof Date
          ? event.createdAt.toISOString()
          : event.createdAt;
      const node = event.nodeId ? ` (\`${event.nodeId}\`)` : "";
      return `- \`${ts}\` **${event.type}**${node} — ${event.summary}`;
    })
    .join("\n");
}

function stepLabel(step: NormalizedEscalationStep): string {
  if (step.label) return step.label;
  switch (step.type) {
    case "notify":
      return `Notify (${step.urgency})`;
    case "wait":
      return `Wait ${step.duration}`;
    case "wait_until":
      return "Wait until working hours";
    case "branch":
      return "Branch";
    case "repeat":
      return `Repeat up to ${step.maxIterations}×`;
    case "end":
      return step.reason ? `End: ${step.reason}` : "End";
    default:
      assertNever(step, "Unknown normalized step type");
  }
}

/**
 * Projects a structured AST into a deterministic `{ nodes, edges }` graph for
 * a visual builder without storing layout coordinates in the database.
 */
export function toGraph(definition: EscalationPathDefinition): EscalationGraph {
  const normalized = normalizeEscalationPath(definition);
  const nodes: EscalationGraphNode[] = [];
  const edges: EscalationGraphEdge[] = [];

  const walk = (
    steps: readonly NormalizedEscalationStep[],
    depth: number,
    parentId: string | null,
    entryEdgeLabel?: string,
    entryConditionSummary?: string,
  ): void => {
    let prevId: string | null = null;
    for (const [index, step] of steps.entries()) {
      const isFirst = index === 0;
      nodes.push({
        id: step.id,
        type: step.type,
        label: stepLabel(step),
        depth,
        parentId,
        ...(isFirst && entryEdgeLabel ? { edgeLabel: entryEdgeLabel } : {}),
        ...(isFirst && entryConditionSummary
          ? { conditionSummary: entryConditionSummary }
          : {}),
      });

      if (prevId !== null) {
        edges.push({ from: prevId, to: step.id });
      } else if (parentId !== null) {
        edges.push({
          from: parentId,
          to: step.id,
          ...(entryEdgeLabel ? { edgeLabel: entryEdgeLabel } : {}),
          ...(entryConditionSummary
            ? { conditionSummary: entryConditionSummary }
            : {}),
        });
      }

      switch (step.type) {
        case "branch":
          for (const branchCase of step.cases) {
            const condSummary = formatCondition(
              branchCase.when,
              normalized,
              {},
            );
            walk(
              branchCase.then,
              depth + 1,
              step.id,
              branchCase.label ?? branchCase.id,
              condSummary,
            );
          }
          if (step.else && step.else.length > 0) {
            walk(step.else, depth + 1, step.id, "else");
          }
          break;
        case "repeat":
          walk(
            step.steps,
            depth + 1,
            step.id,
            `repeat ×${step.maxIterations}`,
            step.stopWhen
              ? `stop when ${formatCondition(step.stopWhen, normalized, {})}`
              : undefined,
          );
          break;
        case "notify":
        case "wait":
        case "wait_until":
        case "end":
          break;
        default:
          assertNever(step, "Unknown normalized step type");
      }

      prevId = step.id;
    }
  };

  walk(normalized.steps, 0, null);
  return { nodes, edges };
}
