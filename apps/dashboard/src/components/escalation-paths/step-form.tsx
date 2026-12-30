"use client";

import {
  formatDurationSeconds,
  tryParseDurationSeconds,
} from "@openstatus/escalation";
import { Add } from "@openstatus/icons";
import { Icon } from "@openstatus/ui/components/custom/icon";
import { Stack } from "@openstatus/ui/components/custom/stack";
import { Button } from "@openstatus/ui/components/ui/button";
import { Input } from "@openstatus/ui/components/ui/input";
import { Label } from "@openstatus/ui/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectValue,
} from "@openstatus/ui/components/ui/select";
import { Switch } from "@openstatus/ui/components/ui/switch";
import { useId, useState } from "react";

import {
  PanelActions,
  PanelField,
  PanelHint,
  PanelIssues,
} from "@/components/content/detail/panel-form";
import { SelectTriggerFull } from "@/components/content/form/layout";
import { ProviderBadge } from "@/components/content/form/monitor";
import { OptionList } from "@/components/content/form/option-list";
import { HeartbeatDurationInput } from "@/components/forms/monitor/heartbeat-duration-input";
import { config } from "@/data/notifications.client";
import type { Step } from "@/lib/escalation-path/draft";
import { channelIds, issueItems } from "@/lib/escalation-path/text";

import { ConditionEditor } from "./condition-editor";
import { useEscalationEditor } from "./editor";
import { HoursEditor } from "./hours-editor";

/** A duration as the engine spells it ("90m" comes back as "1h30m"); "" while empty. */
function DurationField({
  id,
  value,
  onChange,
}: {
  id: string;
  value: string | undefined;
  onChange: (value: string) => void;
}) {
  return (
    <HeartbeatDurationInput
      id={id}
      value={(value ? tryParseDurationSeconds(value) : null) ?? undefined}
      onChange={(seconds) =>
        onChange(seconds && seconds > 0 ? formatDurationSeconds(seconds) : "")
      }
    />
  );
}

type StepOf<T extends Step["type"]> = Extract<Step, { type: T }>;

function NotifyFields({
  step,
  issues,
}: {
  step: StepOf<"notify">;
  /** Drawn under the channels, which is what they are about. */
  issues: React.ReactNode;
}) {
  const { channels, channel, channelName, update, advanced } =
    useEscalationEditor();
  const id = useId();
  const ids = channelIds(step);
  // users and schedules are saved but not notified yet: keep them as they are
  const kept = step.targets.filter((t) => t.type !== "channel");
  const deleted = ids.filter((channelId) => !channel(channelId));
  const patch = (next: Partial<StepOf<"notify">>) =>
    update(step.id, (s) => (s.type === "notify" ? { ...s, ...next } : s));

  return (
    <>
      <PanelField
        label="Channels"
        hint={
          kept.length > 0
            ? `${kept.length} user or schedule ${kept.length === 1 ? "target is" : "targets are"} kept on this step and skipped for now.`
            : undefined
        }
      >
        <OptionList
          noun="channels"
          // a step notifies one or two: the count is on the node
          selectAll={false}
          items={[
            ...deleted.map((channelId) => ({
              id: channelId,
              label: channelName(channelId),
            })),
            ...channels.map((item) => {
              const provider =
                item.provider in config
                  ? config[item.provider as keyof typeof config]
                  : undefined;
              return {
                id: item.id,
                label: item.name,
                badge: provider ? (
                  <ProviderBadge icon={provider.icon}>
                    {provider.label}
                  </ProviderBadge>
                ) : undefined,
              };
            }),
          ]}
          value={ids}
          onValueChange={(next) =>
            patch({
              targets: [
                ...kept,
                ...next.map((notificationId) => ({
                  type: "channel" as const,
                  notificationId,
                })),
              ],
            })
          }
        />
      </PanelField>
      {issues}
      {/* high is what a page is; a step someone set to low still shows it */}
      {advanced || step.urgency !== "high" ? (
        <PanelField
          label="Urgency"
          htmlFor={`${id}-urgency`}
          hint="Low urgency is delivered with a lower priority where the channel has one."
        >
          <Select
            value={step.urgency}
            onValueChange={(urgency) => {
              if (urgency === "high" || urgency === "low") patch({ urgency });
            }}
          >
            <SelectTriggerFull id={`${id}-urgency`}>
              <SelectValue />
            </SelectTriggerFull>
            <SelectContent>
              <SelectItem value="high">High urgency</SelectItem>
              <SelectItem value="low">Low urgency</SelectItem>
            </SelectContent>
          </Select>
        </PanelField>
      ) : null}
    </>
  );
}

function BranchFields({ step }: { step: StepOf<"branch"> }) {
  const { updateCase, addCase, removeCase, setElse } = useEscalationEditor();
  const id = useId();
  return (
    <>
      {step.cases.map((c, i) => (
        <PanelField key={c.id} label={i === 0 ? "If" : "Else if"}>
          <ConditionEditor
            value={c.when}
            onChange={(when) => updateCase(step.id, c.id, when)}
          />
          {step.cases.length > 1 ? (
            <PanelActions>
              <Button
                variant="outline"
                size="sm"
                onClick={() => removeCase(step.id, c.id)}
              >
                Remove condition
              </Button>
            </PanelActions>
          ) : null}
        </PanelField>
      ))}
      <PanelActions>
        <Button variant="outline" size="sm" onClick={() => addCase(step.id)}>
          <Icon icon={Add} />
          Add condition
        </Button>
      </PanelActions>
      <Stack direction="row" gap="2" align="center">
        <Switch
          id={`${id}-else`}
          checked={step.else !== undefined}
          onCheckedChange={(on) => setElse(step.id, on)}
        />
        <Label htmlFor={`${id}-else`}>
          Run other steps when nothing matches
        </Label>
      </Stack>
    </>
  );
}

function RepeatFields({ step }: { step: StepOf<"repeat"> }) {
  const { update } = useEscalationEditor();
  const id = useId();
  // the text as typed, so the field can be empty on the way to a new number
  const [text, setText] = useState(String(step.maxIterations));
  return (
    <PanelField
      label="Rounds"
      htmlFor={`${id}-rounds`}
      hint="Between 1 and 20. Every round needs a wait."
    >
      <Input
        id={`${id}-rounds`}
        type="number"
        inputMode="numeric"
        min={1}
        max={20}
        value={text}
        onChange={(event) => {
          setText(event.target.value);
          const maxIterations = event.target.valueAsNumber;
          if (!Number.isInteger(maxIterations)) return;
          update(step.id, (s) =>
            s.type === "repeat" ? { ...s, maxIterations } : s,
          );
        }}
        onBlur={() => setText(String(step.maxIterations))}
      />
    </PanelField>
  );
}

/** The fields of one step, and what the engine says about it. */
export function StepForm({ step }: { step: Step }) {
  const { update, byNode } = useEscalationEditor();
  const id = useId();
  const issues = <PanelIssues issues={issueItems(byNode.get(step.id))} />;

  return (
    <>
      {step.type === "notify" ? (
        <NotifyFields step={step} issues={issues} />
      ) : null}
      {step.type === "wait" ? (
        <PanelField
          label="Wait for"
          htmlFor={`${id}-duration`}
          hint="The path stops as soon as someone acknowledges."
        >
          <DurationField
            id={`${id}-duration`}
            value={step.duration}
            onChange={(duration) =>
              update(step.id, (s) =>
                s.type === "wait" ? { ...s, duration } : s,
              )
            }
          />
        </PanelField>
      ) : null}
      {step.type === "wait_until" ? (
        <>
          <PanelField label="Working hours" htmlFor={`${id}-hours`}>
            {typeof step.workingHours === "string" ? (
              <HoursEditor
                id={`${id}-hours`}
                value={step.workingHours}
                onChange={(workingHours) =>
                  update(step.id, (s) =>
                    s.type === "wait_until" ? { ...s, workingHours } : s,
                  )
                }
              />
            ) : (
              <PanelHint>Hours defined on this step</PanelHint>
            )}
          </PanelField>
          <PanelField
            label="At most"
            htmlFor={`${id}-max`}
            hint="Carries on after this long, even if the hours have not started."
          >
            <DurationField
              id={`${id}-max`}
              value={step.maxWait ?? "7d"}
              onChange={(maxWait) =>
                update(step.id, (s) =>
                  s.type === "wait_until" ? { ...s, maxWait } : s,
                )
              }
            />
          </PanelField>
        </>
      ) : null}
      {step.type === "branch" ? <BranchFields step={step} /> : null}
      {step.type === "repeat" ? <RepeatFields step={step} /> : null}
      {step.type === "end" ? (
        <PanelField label="Reason" htmlFor={`${id}-reason`} hint="Optional.">
          <Input
            id={`${id}-reason`}
            value={step.reason ?? ""}
            onChange={(event) => {
              const reason = event.target.value || undefined;
              update(step.id, (s) => (s.type === "end" ? { ...s, reason } : s));
            }}
          />
        </PanelField>
      ) : null}
      {step.type === "notify" ? null : issues}
    </>
  );
}
