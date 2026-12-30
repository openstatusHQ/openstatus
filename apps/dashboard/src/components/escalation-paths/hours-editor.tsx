"use client";

import { WEEKDAYS, type Weekday } from "@openstatus/escalation";
import { Add } from "@openstatus/icons";
import { Icon } from "@openstatus/ui/components/custom/icon";
import { Stack } from "@openstatus/ui/components/custom/stack";
import { Button } from "@openstatus/ui/components/ui/button";
import {
  Select,
  SelectContent,
  SelectValue,
} from "@openstatus/ui/components/ui/select";
import { useId, useState } from "react";

import {
  PanelActions,
  PanelHint,
  PanelRow,
  PanelRows,
} from "@/components/content/detail/panel-form";
import {
  PropertyInput,
  PropertySelectItem,
  PropertySelectTrigger,
} from "@/components/content/detail/property-list";
import { ToggleSolid } from "@/components/content/form/fields";
import { TimezoneCombobox } from "@/components/forms/components/timezone-combobox";

import { useEscalationEditor } from "./editor";

const DAY: Record<Weekday, { short: string; long: string }> = {
  mon: { short: "Mo", long: "Monday" },
  tue: { short: "Tu", long: "Tuesday" },
  wed: { short: "We", long: "Wednesday" },
  thu: { short: "Th", long: "Thursday" },
  fri: { short: "Fr", long: "Friday" },
  sat: { short: "Sa", long: "Saturday" },
  sun: { short: "Su", long: "Sunday" },
};

/** A time that can be cleared on the way to a new one; the last full time is put back on blur. */
function TimeInput({
  value,
  onChange,
  ...props
}: Omit<
  React.ComponentProps<typeof PropertyInput>,
  "value" | "onChange" | "type"
> & {
  value: string;
  onChange: (value: string) => void;
}) {
  const [text, setText] = useState({ base: value, text: value });
  return (
    <PropertyInput
      type="time"
      // a new value from outside (a discard) replaces what was typed
      value={text.base === value ? text.text : value}
      onChange={(event) => {
        setText({ base: value, text: event.target.value });
        if (event.target.value) onChange(event.target.value);
      }}
      onBlur={() => setText({ base: value, text: value })}
      {...props}
    />
  );
}

/**
 * The working hours a step or condition points at: which ones, when the path
 * has several, and their days and times. The hours belong to the path, so a
 * change here reaches every step that uses them.
 */
export function HoursEditor({
  value,
  onChange,
  id,
}: {
  /** The name of the hours on the path. */
  value: string;
  onChange: (name: string) => void;
  id?: string;
}) {
  const {
    draft,
    setHoursWindow,
    setHoursTimezone,
    addHoursWindow,
    removeHoursWindow,
  } = useEscalationEditor();
  const fieldId = useId();
  const names = Object.keys(draft.workingHours ?? {});
  const hours = draft.workingHours?.[value];
  const timezone = hours?.timezone ?? draft.timezone;

  return (
    <>
      {/* one set of hours needs no picking; a name the path dropped stays listed */}
      {names.length > 1 || !hours ? (
        <PanelRows>
          <PanelRow label="Hours" htmlFor={id ?? `${fieldId}-name`}>
            <Select value={value} onValueChange={onChange}>
              <PropertySelectTrigger id={id ?? `${fieldId}-name`}>
                <SelectValue />
              </PropertySelectTrigger>
              <SelectContent>
                {(names.includes(value) ? names : [value, ...names]).map(
                  (name) => (
                    <PropertySelectItem key={name} value={name}>
                      {name}
                    </PropertySelectItem>
                  ),
                )}
              </SelectContent>
            </Select>
          </PanelRow>
        </PanelRows>
      ) : null}
      {hours?.windows.map((window, index) => {
        const key = `${fieldId}-${index}`;
        return (
          // windows have no id and keep their order
          <Stack key={key} direction="column" gap="1">
            <Stack direction="row" gap="1" role="group" aria-label="Days">
              {WEEKDAYS.map((day) => (
                <ToggleSolid
                  key={day}
                  aria-label={DAY[day].long}
                  pressed={window.days.includes(day)}
                  onPressedChange={(on) =>
                    setHoursWindow(value, index, {
                      days: WEEKDAYS.filter((d) =>
                        d === day ? on : window.days.includes(d),
                      ),
                    })
                  }
                >
                  {DAY[day].short}
                </ToggleSolid>
              ))}
            </Stack>
            {window.days.length === 1 ? (
              <PanelHint>
                One day stays selected: hours with no day would never start.
              </PanelHint>
            ) : null}
            <PanelRows>
              <PanelRow label="From" htmlFor={`${key}-start`}>
                <TimeInput
                  id={`${key}-start`}
                  value={window.start}
                  onChange={(start) => setHoursWindow(value, index, { start })}
                />
              </PanelRow>
              <PanelRow label="To" htmlFor={`${key}-end`}>
                <TimeInput
                  id={`${key}-end`}
                  value={window.end}
                  aria-invalid={window.start === window.end}
                  onChange={(end) => setHoursWindow(value, index, { end })}
                />
              </PanelRow>
            </PanelRows>
            {window.start === window.end ? (
              <PanelHint tone="destructive">
                Pick an end time that differs from the start.
              </PanelHint>
            ) : window.start > window.end ? (
              <PanelHint>Ends the next day.</PanelHint>
            ) : null}
            {hours.windows.length > 1 ? (
              <PanelActions>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => removeHoursWindow(value, index)}
                >
                  Remove hours
                </Button>
              </PanelActions>
            ) : null}
          </Stack>
        );
      })}
      {hours ? (
        <PanelActions>
          <Button
            variant="outline"
            size="sm"
            onClick={() => addHoursWindow(value)}
          >
            <Icon icon={Add} />
            Add hours
          </Button>
        </PanelActions>
      ) : null}
      {hours && timezone ? (
        <PanelRows>
          <PanelRow label="Time zone" htmlFor={`${fieldId}-zone`}>
            <TimezoneCombobox
              layout="row"
              id={`${fieldId}-zone`}
              value={timezone}
              onValueChange={(zone) => setHoursTimezone(value, zone)}
            />
          </PanelRow>
        </PanelRows>
      ) : null}
      {hours ? (
        <PanelHint>
          Applies to every step of this path that uses working hours.
        </PanelHint>
      ) : null}
    </>
  );
}
