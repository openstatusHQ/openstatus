"use client";

import { WEEKDAYS, type Weekday } from "@openstatus/escalation";
import { Grid } from "@openstatus/ui/components/custom/grid";
import { Stack } from "@openstatus/ui/components/custom/stack";
import { Text } from "@openstatus/ui/components/custom/text";
import { Input } from "@openstatus/ui/components/ui/input";
import { Label } from "@openstatus/ui/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectValue,
} from "@openstatus/ui/components/ui/select";
import { Toggle } from "@openstatus/ui/components/ui/toggle";
import { useId } from "react";

import { SelectTriggerFull } from "@/components/content/form/layout";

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
  const { draft, setHoursWindow } = useEscalationEditor();
  const fieldId = useId();
  const names = Object.keys(draft.workingHours ?? {});
  const hours = draft.workingHours?.[value];
  const timezone = hours?.timezone ?? draft.timezone;

  return (
    <Stack direction="column" gap="3">
      {/* one set of hours needs no picking; a name the path dropped stays listed */}
      {names.length > 1 || !hours ? (
        <Select value={value} onValueChange={onChange}>
          <SelectTriggerFull id={id} aria-label="Working hours">
            <SelectValue />
          </SelectTriggerFull>
          <SelectContent>
            {(names.includes(value) ? names : [value, ...names]).map((name) => (
              <SelectItem key={name} value={name}>
                {name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      ) : null}
      {hours?.windows.map((window, index) => {
        const key = `${fieldId}-${index}`;
        return (
          // windows have no id and keep their order
          <Stack key={key} direction="column" gap="3">
            <Stack direction="row" gap="1" role="group" aria-label="Days">
              {WEEKDAYS.map((day) => (
                <Toggle
                  key={day}
                  variant="outline"
                  size="sm"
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
                </Toggle>
              ))}
            </Stack>
            <Grid cols="2" gap="2">
              <Stack direction="column" gap="1.5">
                <Label htmlFor={`${key}-start`}>From</Label>
                <Input
                  id={`${key}-start`}
                  type="time"
                  value={window.start}
                  onChange={(e) =>
                    setHoursWindow(value, index, { start: e.target.value })
                  }
                />
              </Stack>
              <Stack direction="column" gap="1.5">
                <Label htmlFor={`${key}-end`}>To</Label>
                <Input
                  id={`${key}-end`}
                  type="time"
                  value={window.end}
                  aria-invalid={window.start === window.end}
                  onChange={(e) =>
                    setHoursWindow(value, index, { end: e.target.value })
                  }
                />
              </Stack>
            </Grid>
            {window.start === window.end ? (
              <Text size="xs" tone="destructive">
                Pick an end time that differs from the start.
              </Text>
            ) : window.start > window.end ? (
              <Text size="xs" tone="muted">
                Ends the next day.
              </Text>
            ) : null}
          </Stack>
        );
      })}
      {hours ? (
        <Text size="xs" tone="muted">
          {timezone ? `${timezone} time. ` : ""}
          Applies to every step of this path that uses working hours.
        </Text>
      ) : null}
    </Stack>
  );
}
