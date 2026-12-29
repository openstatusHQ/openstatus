"use client";

import { type Condition, KNOWN_SEVERITIES } from "@openstatus/escalation";
import { Stack } from "@openstatus/ui/components/custom/stack";
import { Text } from "@openstatus/ui/components/custom/text";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@openstatus/ui/components/ui/select";

import { OptionList } from "@/components/content/form/option-list";
import { defaultHours } from "@/lib/escalation-path/draft";
import { conditionText } from "@/lib/escalation-path/text";

import { useEscalationEditor } from "./editor";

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

/** A select of the path's named working hours. */
export function WorkingHoursSelect({
  value,
  onChange,
  id,
}: {
  value: string;
  onChange: (value: string) => void;
  id?: string;
}) {
  const { draft } = useEscalationEditor();
  const names = Object.keys(draft.workingHours ?? {});
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger id={id} aria-label="Working hours">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {/* a name the path dropped stays listed, so the select is not blank */}
        {(names.includes(value) ? names : [value, ...names]).map((name) => (
          <SelectItem key={name} value={name}>
            {name}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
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
  const fallback = defaultHours(draft);
  const hours =
    hoursOf(value) ??
    (value.type === "not" ? hoursOf(value.condition) : undefined) ??
    fallback;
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

  return (
    <Stack direction="column" gap="2">
      <Stack direction="row" gap="2" wrap>
        <Select
          value={kind}
          onValueChange={(next) => {
            if ((next === "during" || next === "outside") && hours) {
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
          <SelectTrigger aria-label="Condition">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {hours ? (
              <>
                <SelectItem value="during">During</SelectItem>
                <SelectItem value="outside">Outside</SelectItem>
              </>
            ) : null}
            <SelectItem value="severity">Severity is</SelectItem>
            {kind === "custom" ? (
              <SelectItem value="custom">Custom</SelectItem>
            ) : null}
          </SelectContent>
        </Select>
        {(kind === "during" || kind === "outside") && hours ? (
          <WorkingHoursSelect
            value={hours}
            onChange={(name) => onChange(withHours(kind, name))}
          />
        ) : null}
      </Stack>
      {kind === "severity" ? (
        <OptionList
          noun="severities"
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
      {kind === "custom" ? (
        <Text font="mono" size="xs" wrap="break">
          {conditionText(value)}
        </Text>
      ) : null}
    </Stack>
  );
}
