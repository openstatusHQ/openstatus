"use client";

import {
  Select,
  SelectContent,
  SelectGroup,
  SelectLabel,
  SelectValue,
} from "@openstatus/ui/components/ui/select";

import {
  InlineSelectItem,
  InlineSelectTrigger,
} from "@/components/common/inline/control";
import {
  HIGHLIGHT_THRESHOLDS,
  type HighlightThreshold,
} from "@/data/history-highlight.client";

const OFF = "off";

/** The percentage under which a month reads red, as an inline sentence trigger like `PeriodSelect`. */
export function HighlightSelect({
  value,
  onValueChange,
}: {
  value: HighlightThreshold | null;
  onValueChange: (value: HighlightThreshold | null) => void;
}) {
  return (
    <Select
      value={value === null ? OFF : String(value)}
      onValueChange={(next) =>
        onValueChange(
          HIGHLIGHT_THRESHOLDS.find((t) => String(t) === next) ?? null,
        )
      }
    >
      <InlineSelectTrigger>
        <SelectValue>
          {value === null ? "No highlight" : `below ${value}%`}
        </SelectValue>
      </InlineSelectTrigger>
      <SelectContent position="item-aligned">
        <SelectGroup>
          <SelectLabel>Highlight</SelectLabel>
          <InlineSelectItem value={OFF}>No highlight</InlineSelectItem>
          {HIGHLIGHT_THRESHOLDS.map((threshold) => (
            <InlineSelectItem key={threshold} value={String(threshold)}>
              Below {threshold}%
            </InlineSelectItem>
          ))}
        </SelectGroup>
      </SelectContent>
    </Select>
  );
}
