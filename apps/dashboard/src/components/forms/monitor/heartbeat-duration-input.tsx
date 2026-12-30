"use client";

import { Stack } from "@openstatus/ui/components/custom/stack";
import { Input } from "@openstatus/ui/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectValue,
} from "@openstatus/ui/components/ui/select";
import { useState } from "react";

import {
  PanelAmount,
  PanelUnitTrigger,
} from "@/components/content/detail/panel-form";
import { PropertySelectItem } from "@/components/content/detail/property-list";
import { SelectTriggerUnit } from "@/components/content/form/monitor";

const UNITS = [
  { value: "60", label: "minutes" },
  { value: "3600", label: "hours" },
  { value: "86400", label: "days" },
] as const;

// A step can wait less than a minute ("30s"): the row offers seconds, so such
// a duration shows, and is typed, as a whole number.
const ROW_UNITS = [{ value: "1", label: "seconds" }, ...UNITS] as const;

type Unit = (typeof ROW_UNITS)[number]["value"];

function largestUnit(seconds: number, withSeconds: boolean): Unit {
  if (withSeconds && seconds % 60 !== 0) return "1";
  if (seconds > 0 && seconds % 86_400 === 0) return "86400";
  if (seconds > 0 && seconds % 3_600 === 0) return "3600";
  return "60";
}

/** A whole number of minutes, hours or days, emitted as seconds. */
export function HeartbeatDurationInput({
  value,
  onChange,
  disabled,
  id,
  layout = "form",
}: {
  value: number | undefined;
  onChange: (seconds: number | undefined) => void;
  disabled?: boolean;
  id?: string;
  /** "row": borderless, for the value column of a panel row. */
  layout?: "form" | "row";
}) {
  const [unit, setUnit] = useState<Unit>(
    largestUnit(value ?? 0, layout === "row"),
  );
  const amount = value === undefined ? "" : String(value / Number(unit));

  const setNextUnit = (next: string) => {
    const nextUnit = ROW_UNITS.find((u) => u.value === next)?.value ?? "60";
    setUnit(nextUnit);
    if (value !== undefined) {
      onChange((value / Number(unit)) * Number(nextUnit));
    }
  };

  if (layout === "row") {
    return (
      <PanelAmount
        id={id}
        disabled={disabled}
        value={amount}
        onChange={(event) => {
          const text = event.target.value.trim();
          const next = Number(text);
          onChange(
            text === "" || !Number.isInteger(next)
              ? undefined
              : next * Number(unit),
          );
        }}
        unit={
          <Select value={unit} disabled={disabled} onValueChange={setNextUnit}>
            <PanelUnitTrigger aria-label="Unit">
              <SelectValue />
            </PanelUnitTrigger>
            <SelectContent>
              {ROW_UNITS.map((u) => (
                <PropertySelectItem key={u.value} value={u.value}>
                  {u.label}
                </PropertySelectItem>
              ))}
            </SelectContent>
          </Select>
        }
      />
    );
  }

  return (
    <Stack direction="row" gap="2">
      <Input
        id={id}
        type="number"
        min={1}
        step={1}
        disabled={disabled}
        value={amount}
        onChange={(event) => {
          const next = event.target.valueAsNumber;
          onChange(Number.isNaN(next) ? undefined : next * Number(unit));
        }}
      />
      <Select value={unit} disabled={disabled} onValueChange={setNextUnit}>
        <SelectTriggerUnit>
          <SelectValue />
        </SelectTriggerUnit>
        <SelectContent>
          {UNITS.map((u) => (
            <SelectItem key={u.value} value={u.value}>
              {u.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Stack>
  );
}
