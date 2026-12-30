"use client";

import {
  formatDurationSeconds,
  tryParseDurationSeconds,
} from "@openstatus/escalation";
import { Add } from "@openstatus/icons";
import { Icon } from "@openstatus/ui/components/custom/icon";
import { Stack } from "@openstatus/ui/components/custom/stack";
import { Text } from "@openstatus/ui/components/custom/text";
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

import { SelectTriggerFull } from "@/components/content/form/layout";
import { ProviderBadge } from "@/components/content/form/monitor";
import { OptionList } from "@/components/content/form/option-list";
import { HeartbeatDurationInput } from "@/components/forms/monitor/heartbeat-duration-input";
import { config } from "@/data/notifications.client";
import type { Step } from "@/lib/escalation-path/draft";
import { channelIds, issueText } from "@/lib/escalation-path/text";

import { ConditionEditor } from "./condition-editor";
import { useEscalationEditor } from "./editor";
import { HoursEditor } from "./hours-editor";

function Field({
  label,
  htmlFor,
  hint,
  children,
}: {
  label: string;
  htmlFor?: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <Stack direction="column" gap="1.5">
      <Label htmlFor={htmlFor}>{label}</Label>
      {children}
      {hint ? (
        <Text tone="muted" size="xs">
          {hint}
        </Text>
      ) : null}
    </Stack>
  );
}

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
      <Field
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
      </Field>
      {issues}
      {/* high is what a page is; a step someone set to low still shows it */}
      {advanced || step.urgency !== "high" ? (
        <Field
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
        </Field>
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
        <Field key={c.id} label={i === 0 ? "If" : "Else if"}>
          <ConditionEditor
            value={c.when}
            onChange={(when) => updateCase(step.id, c.id, when)}
          />
          {step.cases.length > 1 ? (
            <Stack direction="row">
              <Button
                variant="outline"
                size="sm"
                onClick={() => removeCase(step.id, c.id)}
              >
                Remove condition
              </Button>
            </Stack>
          ) : null}
        </Field>
      ))}
      <Stack direction="row">
        <Button variant="outline" size="sm" onClick={() => addCase(step.id)}>
          <Icon icon={Add} />
          Add condition
        </Button>
      </Stack>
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
    <Field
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
    </Field>
  );
}

/** The fields of one step, and what the engine says about it. */
export function StepForm({ step }: { step: Step }) {
  const { update, byNode } = useEscalationEditor();
  const id = useId();
  const found = byNode.get(step.id) ?? [];
  const issues =
    found.length > 0 ? (
      <Stack as="ul" direction="column" gap="1">
        {found.map((issue) => (
          <Text
            as="li"
            key={issue.code + issue.message}
            size="xs"
            tone={issue.severity === "error" ? "destructive" : "warning"}
          >
            {issueText(issue)}
          </Text>
        ))}
      </Stack>
    ) : null;

  return (
    <Stack direction="column" gap="4">
      {step.type === "notify" ? (
        <NotifyFields step={step} issues={issues} />
      ) : null}
      {step.type === "wait" ? (
        <Field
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
        </Field>
      ) : null}
      {step.type === "wait_until" ? (
        <>
          <Field label="Working hours" htmlFor={`${id}-hours`}>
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
              <Text tone="muted" size="sm">
                Hours defined on this step
              </Text>
            )}
          </Field>
          <Field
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
          </Field>
        </>
      ) : null}
      {step.type === "branch" ? <BranchFields step={step} /> : null}
      {step.type === "repeat" ? <RepeatFields step={step} /> : null}
      {step.type === "end" ? (
        <Field label="Reason" htmlFor={`${id}-reason`} hint="Optional.">
          <Input
            id={`${id}-reason`}
            value={step.reason ?? ""}
            onChange={(event) => {
              const reason = event.target.value || undefined;
              update(step.id, (s) => (s.type === "end" ? { ...s, reason } : s));
            }}
          />
        </Field>
      ) : null}
      {step.type === "notify" ? null : issues}
    </Stack>
  );
}
