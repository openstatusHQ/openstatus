"use client";

import { Text } from "@openstatus/ui/components/custom/text";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectValue,
} from "@openstatus/ui/components/ui/select";

import { InlineSelectTrigger } from "@/components/common/inline/inline-select";
import {
  UPTIME_MODES,
  type UptimeMode,
} from "@/data/uptime-calculation.client";

/**
 * The calculation the history counts, as an inline sentence trigger like
 * `DropdownInterval`. Picking another only previews it; the public page keeps
 * `configured` until it is changed in the components configuration.
 */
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
      <InlineSelectTrigger>
        <SelectValue>{current?.label}</SelectValue>
      </InlineSelectTrigger>
      <SelectContent position="item-aligned">
        <SelectGroup>
          <SelectLabel>Uptime calculation</SelectLabel>
          {UPTIME_MODES.map((mode) => (
            <SelectItem key={mode.value} value={mode.value}>
              {mode.label}
              {mode.value === configured ? (
                <Text tone="muted" size="xs">
                  Public
                </Text>
              ) : null}
            </SelectItem>
          ))}
        </SelectGroup>
      </SelectContent>
    </Select>
  );
}
