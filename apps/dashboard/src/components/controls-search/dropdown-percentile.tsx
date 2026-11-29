"use client";

import {
  Select,
  SelectContent,
  SelectGroup,
  SelectLabel,
  SelectValue,
} from "@openstatus/ui/components/ui/select";
import { SelectTrigger } from "@radix-ui/react-select";
import { parseAsStringLiteral, useQueryState } from "nuqs";

import {
  InlineControlButton,
  InlineSelectItem,
} from "@/components/common/inline/inline-control";
import { PERCENTILES } from "@/data/metrics.client";

const parsePercentile = parseAsStringLiteral(PERCENTILES).withDefault("p50");

export function DropdownPercentile() {
  const [percentile, setPercentile] = useQueryState(
    "percentile",
    parsePercentile,
  );

  return (
    <Select
      value={percentile}
      onValueChange={(value) =>
        setPercentile(value as (typeof PERCENTILES)[number])
      }
    >
      <SelectTrigger asChild>
        <InlineControlButton capitalize>
          <SelectValue />
        </InlineControlButton>
      </SelectTrigger>
      <SelectContent position="item-aligned">
        <SelectGroup>
          <SelectLabel>Percentile</SelectLabel>
          {PERCENTILES.map((item) => (
            <InlineSelectItem key={item} value={item} capitalize>
              {item}
            </InlineSelectItem>
          ))}
        </SelectGroup>
      </SelectContent>
    </Select>
  );
}
