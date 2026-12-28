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
} from "@/components/common/inline/control";
import {
  HIGHLIGHT_THRESHOLDS,
  type HighlightThreshold,
} from "@/data/history-highlight.client";

const OFF = "off";

/** The percentage under which a month reads red. */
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
      <InlineSelectTrigger label="Highlight">
        <SelectValue>{value === null ? "None" : `Below ${value}%`}</SelectValue>
      </InlineSelectTrigger>
      <InlineSelectContent>
        <SelectGroup>
          <InlineSelectItem value={OFF}>No highlight</InlineSelectItem>
          {HIGHLIGHT_THRESHOLDS.map((threshold) => (
            <InlineSelectItem key={threshold} value={String(threshold)}>
              Below {threshold}%
            </InlineSelectItem>
          ))}
        </SelectGroup>
      </InlineSelectContent>
    </Select>
  );
}
