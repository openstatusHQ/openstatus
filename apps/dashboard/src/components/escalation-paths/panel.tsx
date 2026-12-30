"use client";

import { Close } from "@openstatus/icons";
import { Icon } from "@openstatus/ui/components/custom/icon";
import { Stack } from "@openstatus/ui/components/custom/stack";
import { Text } from "@openstatus/ui/components/custom/text";
import { Button } from "@openstatus/ui/components/ui/button";
import { Label } from "@openstatus/ui/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectValue,
} from "@openstatus/ui/components/ui/select";
import { useId } from "react";

import { StatusDot } from "@/components/common/status/dot";
import {
  PropertyItem,
  PropertySection,
} from "@/components/content/detail/properties";
import { FlowIssue } from "@/components/content/flow/flow";
import { SelectTriggerFull } from "@/components/content/form/layout";
import { OptionList } from "@/components/content/form/option-list";
import {
  type Position,
  type Step,
  type TriggerMode,
  triggerMode,
} from "@/lib/escalation-path/draft";
import type { ArmData, Graph } from "@/lib/escalation-path/graph";
import {
  conditionText,
  issueText,
  triggerText,
} from "@/lib/escalation-path/text";

import { TRIGGER, armLabel } from "./canvas";
import { ConditionEditor } from "./condition-editor";
import { useEscalationEditor } from "./editor";
import { StepForm } from "./step-form";
import { STEP_META, StepLabel } from "./step-label";
import { StepMenu } from "./step-menu";

function PanelHeader({
  title,
  children,
}: {
  title: string;
  children?: React.ReactNode;
}) {
  const { select } = useEscalationEditor();
  return (
    <Stack direction="row" gap="1" align="center">
      <Text size="sm" weight="medium" truncate grow>
        {title}
      </Text>
      {children}
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label="Close"
        onClick={() => select(null)}
      >
        <Icon icon={Close} tone="muted" />
      </Button>
    </Stack>
  );
}

/** The selected step: its menu and its fields. */
export function StepPanel({ step, at }: { step: Step; at: Position }) {
  const { resets } = useEscalationEditor();
  return (
    <Stack direction="column" gap="4">
      <PanelHeader title={STEP_META[step.type].label}>
        <StepMenu step={step} at={at} />
      </PanelHeader>
      <StepForm key={`${step.id}:${resets}`} step={step} />
    </Stack>
  );
}

/** The selected arm of a branch: its condition, or what "otherwise" does. */
export function ArmPanel({ arm }: { arm: ArmData }) {
  const { updateCase, removeCase, setElse, select, byNode } =
    useEscalationEditor();
  return (
    <Stack direction="column" gap="4">
      <PanelHeader title={armLabel(arm)} />
      {arm.kind === "case" ? (
        <>
          <ConditionEditor
            value={arm.when}
            onChange={(when) => updateCase(arm.branchId, arm.caseId, when)}
          />
          {(byNode.get(arm.caseId) ?? []).map((issue) => (
            <Text
              key={issue.code + issue.message}
              size="xs"
              tone={issue.severity === "error" ? "destructive" : "warning"}
            >
              {issueText(issue)}
            </Text>
          ))}
          {arm.only ? null : (
            <Stack direction="row">
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  removeCase(arm.branchId, arm.caseId);
                  select(null);
                }}
              >
                Remove condition
              </Button>
            </Stack>
          )}
        </>
      ) : (
        <>
          <Text tone="muted" size="sm">
            {arm.empty
              ? "When nothing matches, the path carries on with the next step."
              : "Runs when no condition matches."}
          </Text>
          <Stack direction="row">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setElse(arm.branchId, arm.empty)}
            >
              {arm.empty ? "Add steps for this case" : "Remove these steps"}
            </Button>
          </Stack>
        </>
      )}
    </Stack>
  );
}

const MODES: Record<TriggerMode, string> = {
  none: "Not started by alerts",
  any: "Alerts from any source",
  sources: "Alerts from chosen sources",
};

/** What starts the path: no alert, any alert source, or the chosen ones. */
export function TriggerPanel() {
  const { draft, sources, setTrigger } = useEscalationEditor();
  const id = useId();
  const mode = triggerMode(draft);
  const [trigger, ...others] = draft.triggers ?? [];
  const sourceIds = trigger?.sourceIds ?? [];
  // a source that was deleted stays listed, so it can be unticked
  const deleted = sourceIds.filter((s) => !sources.some((x) => x.id === s));

  return (
    <Stack direction="column" gap="4">
      <PanelHeader title="Trigger" />
      <Stack direction="column" gap="1.5">
        <Label htmlFor={`${id}-mode`}>Starts on</Label>
        <Select
          value={mode}
          onValueChange={(next) => {
            if (next === "none" || next === "any") setTrigger(next, []);
            // the engine rejects an empty list: start from every source there is
            if (next === "sources" && sources.length > 0) {
              setTrigger(
                next,
                sourceIds.length > 0 ? sourceIds : sources.map((s) => s.id),
              );
            }
          }}
        >
          <SelectTriggerFull id={`${id}-mode`}>
            <SelectValue />
          </SelectTriggerFull>
          <SelectContent>
            <SelectItem value="none">{MODES.none}</SelectItem>
            <SelectItem value="any">{MODES.any}</SelectItem>
            {sources.length > 0 || mode === "sources" ? (
              <SelectItem value="sources">{MODES.sources}</SelectItem>
            ) : null}
          </SelectContent>
        </Select>
        {mode === "none" ? (
          <Text tone="muted" size="xs">
            The path runs only when it is started through the API.
          </Text>
        ) : null}
      </Stack>
      {mode === "sources" ? (
        <OptionList
          noun="sources"
          items={[
            ...deleted.map((s) => ({ id: s, label: `Deleted source #${s}` })),
            ...sources.map((s) => ({ id: s.id, label: s.name })),
          ]}
          value={sourceIds}
          onValueChange={(next) => {
            if (next.length > 0) setTrigger("sources", next);
          }}
        />
      ) : null}
      {trigger?.sourceKinds ? (
        <Text tone="muted" size="xs">
          Only alerts of kind {trigger.sourceKinds.join(", ")}.
        </Text>
      ) : null}
      {trigger?.where ? (
        <Text tone="muted" size="xs">
          Only when {conditionText(trigger.where)}.
        </Text>
      ) : null}
      {others.length > 0 ? (
        <Text tone="muted" size="xs">
          {others.length === 1
            ? "This path has 1 more trigger, set through the API. It is kept as it is."
            : `This path has ${others.length} more triggers, set through the API. They are kept as they are.`}
        </Text>
      ) : null}
    </Stack>
  );
}

const WEEK = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
const DAY: Record<string, string> = {
  mon: "Mon",
  tue: "Tue",
  wed: "Wed",
  thu: "Thu",
  fri: "Fri",
  sat: "Sat",
  sun: "Sun",
};

function daysText(days: string[]) {
  const sorted = [...days].sort((a, b) => WEEK.indexOf(a) - WEEK.indexOf(b));
  const first = sorted[0];
  const last = sorted.at(-1);
  if (!first || !last) return "";
  const run =
    WEEK.indexOf(last) - WEEK.indexOf(first) === sorted.length - 1 &&
    sorted.length > 2;
  return run
    ? `${DAY[first]}–${DAY[last]}`
    : sorted.map((day) => DAY[day]).join(", ");
}

/**
 * The path itself: what is wrong with it first, each issue a way to its step.
 * Renders in the panel and, while that is closed, on the line under the title.
 */
export function PathProperties({
  enabled,
  saving,
  version,
  onEnabledChange,
  onJump,
  graph,
}: {
  enabled: boolean;
  saving: boolean;
  version: number;
  onEnabledChange: (enabled: boolean) => void;
  onJump: (id: string) => void;
  graph: Pick<Graph, "steps" | "arms">;
}) {
  const { draft, issues, sources } = useEscalationEditor();
  const trigger = draft.triggers?.[0];
  const hours = Object.entries(draft.workingHours ?? {});
  // what an issue is about: a step, a branch condition, the trigger, or the path
  const target = (nodeId: string | undefined) => {
    if (!nodeId) return undefined;
    const step = graph.steps.get(nodeId)?.step;
    if (step) return { id: nodeId, label: <StepLabel step={step} /> };
    const arm = graph.arms.get(`${nodeId}:arm`);
    if (arm?.kind === "case") {
      return {
        id: `${nodeId}:arm`,
        label: `${armLabel(arm)} ${conditionText(arm.when)}`,
      };
    }
    if (draft.triggers?.some((t) => t.id === nodeId)) {
      return { id: TRIGGER, label: "Trigger" };
    }
    return undefined;
  };

  return (
    <>
      {issues.length > 0 ? (
        <PropertyItem label="Issues" panel={false} tabular>
          {issues.length}
        </PropertyItem>
      ) : null}
      {issues.length > 0 ? (
        <PropertySection label="Issues" count={issues.length} inline="hide">
          {issues.map((issue) => {
            const at = target(issue.nodeId);
            return (
              <PropertyItem
                key={(issue.nodeId ?? "path") + issue.code + issue.message}
                label={issue.severity === "error" ? "Error" : "Warning"}
              >
                {at ? (
                  <FlowIssue
                    issue={issue.severity}
                    title={issueText(issue)}
                    onClick={() => onJump(at.id)}
                  >
                    {at.label}
                  </FlowIssue>
                ) : (
                  <Text title={issueText(issue)}>{issueText(issue)}</Text>
                )}
              </PropertyItem>
            );
          })}
        </PropertySection>
      ) : null}
      <PropertySection label="Properties">
        <PropertyItem
          label="Status"
          saving={saving}
          options={[
            { value: "enabled", label: "Enabled" },
            { value: "disabled", label: "Disabled" },
          ]}
          value={enabled ? "enabled" : "disabled"}
          onValueChange={(value) => {
            if ((value === "enabled") !== enabled) {
              onEnabledChange(value === "enabled");
            }
          }}
          renderOption={(option) => (
            <>
              <StatusDot
                variant={option.value === "enabled" ? "success" : "default"}
              />
              {option.label}
            </>
          )}
        />
        <PropertyItem label="Version" tabular inline="hide">
          {version}
        </PropertyItem>
        <PropertyItem label="Timezone" muted={!draft.timezone}>
          {draft.timezone ?? "Not set"}
        </PropertyItem>
      </PropertySection>
      <PropertySection label="Trigger">
        <PropertyItem label="Starts on" muted={!trigger}>
          {triggerText(
            draft,
            (id) => sources.find((x) => x.id === id)?.name ?? `Source #${id}`,
          )}
        </PropertyItem>
      </PropertySection>
      {hours.length > 0 ? (
        <PropertySection
          label="Working hours"
          count={hours.length}
          inline="hide"
        >
          {hours.map(([name, value]) => (
            <PropertyItem key={name} label={name} mono>
              {value.windows
                .map((w) => `${daysText(w.days)} ${w.start}–${w.end}`)
                .join(", ")}
            </PropertyItem>
          ))}
        </PropertySection>
      ) : null}
    </>
  );
}
