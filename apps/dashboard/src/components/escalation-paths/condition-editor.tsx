"use client";

import { type Condition, KNOWN_SEVERITIES } from "@openstatus/escalation";
import { Stack } from "@openstatus/ui/components/custom/stack";
import { Text } from "@openstatus/ui/components/custom/text";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectValue,
} from "@openstatus/ui/components/ui/select";

import { PanelHint } from "@/components/content/detail/panel-form";
import { SelectTriggerFull } from "@/components/content/form/layout";
import { OptionList } from "@/components/content/form/option-list";
import { HOURS_NAME, defaultHours } from "@/lib/escalation-path/draft";
import { conditionText } from "@/lib/escalation-path/text";

import { useEscalationEditor } from "./editor";
import { HoursEditor } from "./hours-editor";

const SEVERITIES: string[] = [...KNOWN_SEVERITIES];

type Kind = "during" | "outside" | "severity" | "custom";

const hoursOf = (c: Condition) =>
  c.type === "working_hours" && typeof c.workingHours === "string"
    ? c.workingHours
    : undefined;

function kindOf(c: Condition): Kind {
  if (hoursOf(c)) return "during";
  if (c.type === "not" && hoursOf(c.condition)) return "outside";
  // any other shape (case-insensitive, a severity alerts do not have) is
  // shown as text, so editing cannot drop what it says
  if (
    c.type === "field" &&
    c.path === "severity" &&
    c.op === "in" &&
    !c.caseInsensitive &&
    Array.isArray(c.value) &&
    c.value.every((v) => SEVERITIES.includes(String(v)))
  ) {
    return "severity";
  }
  return "custom";
}

/**
 * The conditions people reach for. Anything else the engine allows (groups,
 * other fields) shows as text and is saved back untouched.
 */
export function ConditionEditor({
  value,
  onChange,
}: {
  value: Condition;
  onChange: (value: Condition) => void;
}) {
  const { draft } = useEscalationEditor();
  const kind = kindOf(value);
  // hours the path does not have yet are added when a condition names them
  const hours =
    hoursOf(value) ??
    (value.type === "not" ? hoursOf(value.condition) : undefined) ??
    defaultHours(draft) ??
    HOURS_NAME;
  const severities =
    value.type === "field" && Array.isArray(value.value)
      ? value.value.map(String)
      : [];
  const withHours = (next: "during" | "outside", name: string): Condition =>
    next === "during"
      ? { type: "working_hours", workingHours: name }
      : {
          type: "not",
          condition: { type: "working_hours", workingHours: name },
        };

  const onHours = kind === "during" || kind === "outside";

  return (
    <Stack direction="column" gap="3">
      <Select
        value={kind}
        onValueChange={(next) => {
          if (next === "during" || next === "outside") {
            onChange(withHours(next, hours));
          }
          if (next === "severity") {
            onChange({
              type: "field",
              path: "severity",
              op: "in",
              value: ["critical"],
            });
          }
        }}
      >
        <SelectTriggerFull aria-label="Condition">
          <SelectValue />
        </SelectTriggerFull>
        <SelectContent>
          <SelectItem value="during">During working hours</SelectItem>
          <SelectItem value="outside">Outside working hours</SelectItem>
          <SelectItem value="severity">Severity is</SelectItem>
          {kind === "custom" ? (
            <SelectItem value="custom">Custom</SelectItem>
          ) : null}
        </SelectContent>
      </Select>
      {onHours ? (
        <HoursEditor
          value={hours}
          onChange={(name) => onChange(withHours(kind, name))}
        />
      ) : null}
      {kind === "severity" ? (
        <OptionList
          noun="severities"
          selectAll={false}
          items={SEVERITIES.map((severity) => ({
            id: severity,
            label: severity,
          }))}
          value={severities}
          onValueChange={(next) => {
            // a condition on no severity would never match
            if (next.length === 0) return;
            onChange({
              type: "field",
              path: "severity",
              op: "in",
              value: next,
            });
          }}
        />
      ) : null}
      {kind === "severity" && severities.length === 1 ? (
        <PanelHint>
          One severity stays ticked: a condition on none would never match.
        </PanelHint>
      ) : null}
      {kind === "custom" ? (
        <Text font="mono" size="xs" wrap="break">
          {conditionText(value)}
        </Text>
      ) : null}
    </Stack>
  );
}
