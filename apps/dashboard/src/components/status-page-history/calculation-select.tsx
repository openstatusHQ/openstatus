"use client";

import {
  Select,
  SelectGroup,
  SelectValue,
} from "@openstatus/ui/components/ui/select";

import {
  InlineSelectItem,
  InlineSelectTrigger,
  InlineSelectContent,
  InlineSelectMeta,
} from "@/components/common/inline/control";
import {
  UPTIME_MODES,
  type UptimeMode,
} from "@/data/uptime-calculation.client";

/** Picking another only previews it: the public page keeps `configured`. */
export function CalculationSelect({
  value,
  configured,
  onValueChange,
}: {
  value: UptimeMode;
  configured: UptimeMode;
  /** null for the page's own calculation, so the search param drops out */
  onValueChange: (value: UptimeMode | null) => void;
}) {
  const current = UPTIME_MODES.find((m) => m.value === value);
  return (
    <Select
      value={value}
      onValueChange={(next) => {
        const mode = UPTIME_MODES.find((m) => m.value === next)?.value;
        if (mode) onValueChange(mode === configured ? null : mode);
      }}
    >
      <InlineSelectTrigger label="Calculation">
        <SelectValue>{current?.label}</SelectValue>
      </InlineSelectTrigger>
      <InlineSelectContent>
        <SelectGroup>
          {UPTIME_MODES.map((mode) => (
            <InlineSelectItem key={mode.value} value={mode.value}>
              {mode.label}
              {mode.value === configured ? (
                <InlineSelectMeta>Public</InlineSelectMeta>
              ) : null}
            </InlineSelectItem>
          ))}
        </SelectGroup>
      </InlineSelectContent>
    </Select>
  );
}
