"use client";

import {
  Select,
  SelectGroup,
  SelectValue,
} from "@openstatus/ui/components/ui/select";
import { parseAsStringLiteral, useQueryState } from "nuqs";

import {
  InlineSelectTrigger,
  InlineSelectItem,
  InlineSelectContent,
} from "@/components/common/inline/control";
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
      <InlineSelectTrigger label="Percentile" capitalize>
        <SelectValue />
      </InlineSelectTrigger>
      <InlineSelectContent>
        <SelectGroup>
          {PERCENTILES.map((item) => (
            <InlineSelectItem key={item} value={item} capitalize>
              {item}
            </InlineSelectItem>
          ))}
        </SelectGroup>
      </InlineSelectContent>
    </Select>
  );
}
