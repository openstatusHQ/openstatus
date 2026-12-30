"use client";

import {
  ApiTrigger,
  Notification,
  Pending,
  Refresh,
  Schedule,
  Stop,
  Warning,
} from "@openstatus/icons";
import { Text } from "@openstatus/ui/components/custom/text";

import {
  FlowGlyphs,
  FlowMark,
  FlowTime,
  FlowValue,
} from "@/components/content/flow/flow";
import { config } from "@/data/notifications.client";
import type { Step, StepType } from "@/lib/escalation-path/draft";
import { urgencyVariant } from "@/lib/escalation-path/marks";
import {
  channelIds,
  durationText,
  hoursName,
  offsetMeaning,
  offsetText,
} from "@/lib/escalation-path/text";

import { useEscalationEditor } from "./editor";

type Glyph = React.ComponentType<{ className?: string }>;

export const STEP_META: Record<
  StepType,
  { label: string; hint: string; icon: Glyph }
> = {
  notify: {
    label: "Notify",
    hint: "Send the alert to channels",
    icon: Notification,
  },
  wait: {
    label: "Wait",
    hint: "Give people time to acknowledge",
    icon: Pending,
  },
  wait_until: {
    label: "Wait until working hours",
    hint: "Hold until a window opens",
    icon: Schedule,
  },
  branch: {
    label: "Branch",
    hint: "Take a different path on a condition",
    icon: ApiTrigger,
  },
  repeat: { label: "Repeat", hint: "Run steps again", icon: Refresh },
  end: { label: "End", hint: "Stop the path here", icon: Stop },
};

// two fit beside the longest time label; the count says the rest
const MAX_GLYPHS = 2;

const isProvider = (provider: string): provider is keyof typeof config =>
  provider in config;

/** A label written to fit a node: the verb and the one value that matters. */
export function StepLabel({ step }: { step: Step }) {
  const { channel } = useEscalationEditor();
  switch (step.type) {
    case "notify": {
      const ids = channelIds(step);
      if (ids.length === 0) {
        return (
          <>
            Notify <Text tone="destructive">nobody</Text>
          </>
        );
      }
      const glyphs = new Map<string, { icon: Glyph; warning?: boolean }>();
      for (const id of ids) {
        const provider = channel(id)?.provider;
        if (provider && isProvider(provider)) {
          glyphs.set(provider, { icon: config[provider].icon });
        } else {
          glyphs.set("deleted", { icon: Warning, warning: true });
        }
      }
      return (
        <>
          Notify{" "}
          <FlowGlyphs
            glyphs={[...glyphs]
              .slice(0, MAX_GLYPHS)
              .map(([key, glyph]) => ({ key, ...glyph }))}
          />{" "}
          <FlowValue mono>{ids.length}</FlowValue>
          <Text srOnly>{ids.length === 1 ? " channel" : " channels"}</Text>
          {/* high is what a page is: only the exception is marked */}
          {step.urgency === "low" ? (
            <>
              {" "}
              <FlowMark variant={urgencyVariant("low")} />
              <Text size="xs">low</Text>
              <Text srOnly> urgency</Text>
            </>
          ) : null}
        </>
      );
    }
    case "wait":
      return (
        <>
          Wait <FlowValue mono>{durationText(step.duration)}</FlowValue>
        </>
      );
    case "wait_until":
      return (
        <>
          Until <FlowValue>{hoursName(step)}</FlowValue> hours
        </>
      );
    case "branch":
      return <>Branch</>;
    case "repeat":
      return (
        <>
          Repeat <FlowValue mono>×{step.maxIterations}</FlowValue>
        </>
      );
    case "end":
      return <>End</>;
  }
}

/** When the step starts if nobody acknowledges, counted from the trigger. */
export function StepTime({ id }: { id: string }) {
  const offset = useEscalationEditor().times.get(id);
  if (!offset) return null;
  return (
    <FlowTime meaning={offsetMeaning(offset)}>{offsetText(offset)}</FlowTime>
  );
}
