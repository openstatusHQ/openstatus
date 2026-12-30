"use client";

import {
  formatDurationSeconds,
  tryParseDurationSeconds,
} from "@openstatus/escalation";
import { Add } from "@openstatus/icons";
import { Icon } from "@openstatus/ui/components/custom/icon";
import { Button } from "@openstatus/ui/components/ui/button";
import {
  Select,
  SelectContent,
  SelectValue,
} from "@openstatus/ui/components/ui/select";
import { useId, useState } from "react";

import { StatusDot } from "@/components/common/status/dot";
import {
  PanelActions,
  PanelChecklist,
  PanelHint,
  PanelIssues,
  PanelRow,
  PanelRows,
  PanelSection,
} from "@/components/content/detail/panel-form";
import {
  PropertyInput,
  PropertySelectItem,
  PropertySelectTrigger,
} from "@/components/content/detail/property-list";
import { HeartbeatDurationInput } from "@/components/forms/monitor/heartbeat-duration-input";
import { config } from "@/data/notifications.client";
import type { Step } from "@/lib/escalation-path/draft";
import { urgencyVariant } from "@/lib/escalation-path/marks";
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
      layout="row"
      id={id}
      value={(value ? tryParseDurationSeconds(value) : null) ?? undefined}
      onChange={(seconds) =>
        onChange(seconds && seconds > 0 ? formatDurationSeconds(seconds) : "")
      }
    />
  );
}

type StepOf<T extends Step["type"]> = Extract<Step, { type: T }>;

/** The rows of a step that sit under its own heading; null when it has none. */
export function StepRows({ step }: { step: Step }) {
  const { update, setElse, advanced } = useEscalationEditor();
  const id = useId();
  // the text as typed, so the field can be empty on the way to a new number
  const [rounds, setRounds] = useState(
    step.type === "repeat" ? String(step.maxIterations) : "",
  );

  if (step.type === "notify") {
    // high is what a page is; a step someone set to low still shows it
    if (!advanced && step.urgency === "high") return null;
    return (
      <>
        <PanelRows>
          <PanelRow label="Urgency" htmlFor={`${id}-urgency`}>
            <Select
              value={step.urgency}
              onValueChange={(urgency) => {
                if (urgency !== "high" && urgency !== "low") return;
                update(step.id, (s) =>
                  s.type === "notify" ? { ...s, urgency } : s,
                );
              }}
            >
              <PropertySelectTrigger id={`${id}-urgency`}>
                <SelectValue />
              </PropertySelectTrigger>
              <SelectContent>
                {(["high", "low"] as const).map((urgency) => (
                  <PropertySelectItem key={urgency} value={urgency}>
                    <StatusDot
                      variant={urgencyVariant(urgency)}
                      shape="square"
                    />
                    {urgency === "high" ? "High" : "Low"}
                  </PropertySelectItem>
                ))}
              </SelectContent>
            </Select>
          </PanelRow>
        </PanelRows>
        <PanelHint>
          Low urgency is delivered with a lower priority where the channel has
          one.
        </PanelHint>
      </>
    );
  }
  if (step.type === "wait") {
    return (
      <>
        <PanelRows>
          <PanelRow label="Wait for" htmlFor={`${id}-duration`}>
            <DurationField
              id={`${id}-duration`}
              value={step.duration}
              onChange={(duration) =>
                update(step.id, (s) =>
                  s.type === "wait" ? { ...s, duration } : s,
                )
              }
            />
          </PanelRow>
        </PanelRows>
        <PanelHint>The path stops as soon as someone acknowledges.</PanelHint>
      </>
    );
  }
  if (step.type === "wait_until") {
    return (
      <>
        <PanelRows>
          <PanelRow label="At most" htmlFor={`${id}-max`}>
            <DurationField
              id={`${id}-max`}
              value={step.maxWait ?? "7d"}
              onChange={(maxWait) =>
                update(step.id, (s) =>
                  s.type === "wait_until" ? { ...s, maxWait } : s,
                )
              }
            />
          </PanelRow>
        </PanelRows>
        <PanelHint>
          Carries on after this long, even if the hours have not started.
        </PanelHint>
      </>
    );
  }
  if (step.type === "branch") {
    return (
      <PanelRows>
        <PanelRow label="Otherwise" htmlFor={`${id}-else`}>
          <Select
            value={step.else === undefined ? "carry" : "steps"}
            onValueChange={(next) => setElse(step.id, next === "steps")}
          >
            <PropertySelectTrigger id={`${id}-else`}>
              <SelectValue />
            </PropertySelectTrigger>
            <SelectContent>
              <PropertySelectItem value="carry">Carry on</PropertySelectItem>
              <PropertySelectItem value="steps">Run steps</PropertySelectItem>
            </SelectContent>
          </Select>
        </PanelRow>
      </PanelRows>
    );
  }
  if (step.type === "repeat") {
    return (
      <>
        <PanelRows>
          <PanelRow label="Rounds" htmlFor={`${id}-rounds`}>
            <PropertyInput
              id={`${id}-rounds`}
              inputMode="numeric"
              value={rounds}
              onChange={(event) => {
                setRounds(event.target.value);
                const maxIterations = Number(event.target.value.trim());
                if (!event.target.value.trim()) return;
                if (!Number.isInteger(maxIterations)) return;
                update(step.id, (s) =>
                  s.type === "repeat" ? { ...s, maxIterations } : s,
                );
              }}
              onBlur={() => setRounds(String(step.maxIterations))}
            />
          </PanelRow>
        </PanelRows>
        <PanelHint>Between 1 and 20. Every round needs a wait.</PanelHint>
      </>
    );
  }
  return (
    <PanelRows>
      <PanelRow label="Reason" htmlFor={`${id}-reason`}>
        <PropertyInput
          id={`${id}-reason`}
          placeholder="Optional"
          value={step.reason ?? ""}
          onChange={(event) => {
            const reason = event.target.value || undefined;
            update(step.id, (s) => (s.type === "end" ? { ...s, reason } : s));
          }}
        />
      </PanelRow>
    </PanelRows>
  );
}

function ChannelsSection({ step }: { step: StepOf<"notify"> }) {
  const { channels, channel, channelName, update, byNode } =
    useEscalationEditor();
  const ids = channelIds(step);
  // users and schedules are saved but not notified yet: keep them as they are
  const kept = step.targets.filter((t) => t.type !== "channel");
  const deleted = ids.filter((channelId) => !channel(channelId));
  return (
    <PanelSection label="Channels" count={ids.length}>
      <PanelChecklist
        noun="channels"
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
              meta: provider?.label,
              metaIcon: provider?.icon,
            };
          }),
        ]}
        value={ids}
        onValueChange={(next) =>
          update(step.id, (s) =>
            s.type === "notify"
              ? {
                  ...s,
                  targets: [
                    ...kept,
                    ...next.map((notificationId) => ({
                      type: "channel" as const,
                      notificationId,
                    })),
                  ],
                }
              : s,
          )
        }
      />
      {kept.length > 0 ? (
        <PanelHint>
          {kept.length} user or schedule{" "}
          {kept.length === 1 ? "target is" : "targets are"} kept on this step
          and skipped for now.
        </PanelHint>
      ) : null}
      <PanelIssues issues={issueItems(byNode.get(step.id))} />
    </PanelSection>
  );
}

function CaseSections({ step }: { step: StepOf<"branch"> }) {
  const { updateCase, addCase, removeCase, byNode } = useEscalationEditor();
  return (
    <>
      {step.cases.map((c, i) => (
        <PanelSection key={c.id} label={i === 0 ? "If" : "Else if"}>
          <ConditionEditor
            value={c.when}
            onChange={(when) => updateCase(step.id, c.id, when)}
          />
          <PanelIssues issues={issueItems(byNode.get(c.id))} />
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
        </PanelSection>
      ))}
      <PanelActions>
        <Button variant="outline" size="sm" onClick={() => addCase(step.id)}>
          <Icon icon={Add} />
          Add condition
        </Button>
      </PanelActions>
    </>
  );
}

/** The sections of a step after its own: its lists, and what the engine says about it. */
export function StepSections({ step }: { step: Step }) {
  const { update, byNode } = useEscalationEditor();
  const id = useId();
  if (step.type === "notify") return <ChannelsSection step={step} />;
  return (
    <>
      {step.type === "wait_until" ? (
        <PanelSection label="Working hours">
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
        </PanelSection>
      ) : null}
      {step.type === "branch" ? <CaseSections step={step} /> : null}
      <PanelIssues issues={issueItems(byNode.get(step.id))} />
    </>
  );
}
