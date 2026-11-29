"use client";

import {
  Select,
  SelectContent,
  SelectGroup,
  SelectLabel,
  SelectValue,
} from "@openstatus/ui/components/ui/select";
import { SelectTrigger } from "@radix-ui/react-select";
import { useQuery } from "@tanstack/react-query";
import { parseAsStringLiteral, useQueryState } from "nuqs";
import { useState } from "react";

import {
  InlineControlButton,
  InlineSelectItem,
  InlineSelectItemLock,
} from "@/components/common/inline/inline-control";
import { UpgradeDialog } from "@/components/dialogs/upgrade";
import { PERIODS, isPaidPeriod } from "@/data/metrics.client";
import { useTRPC } from "@/lib/trpc/client";

// TODO: where to move it?
export const PERIOD_VALUES = [
  {
    value: "1d",
    label: "Last day",
  },
  {
    value: "7d",
    label: "Last 7 days",
  },
  {
    value: "14d",
    label: "Last 14 days",
  },
  {
    value: "30d",
    label: "Last 30 days",
  },
  {
    value: "90d",
    label: "Last 90 days",
  },
] satisfies { value: (typeof PERIODS)[number]; label: string }[];

const parsePeriod = parseAsStringLiteral(PERIODS).withDefault("1d");

export function DropdownPeriod() {
  const [period, setPeriod] = useQueryState("period", parsePeriod);
  const [upgradeOpen, setUpgradeOpen] = useState(false);
  const trpc = useTRPC();
  const { data: workspace } = useQuery(trpc.workspace.get.queryOptions());
  const isFree = workspace?.plan === "free";

  return (
    <>
      <Select
        value={period}
        onValueChange={(value) => {
          const next = value as (typeof PERIODS)[number];
          if (isFree && isPaidPeriod(next)) setUpgradeOpen(true);
          else setPeriod(next);
        }}
      >
        <SelectTrigger asChild>
          <InlineControlButton>
            <SelectValue />
          </InlineControlButton>
        </SelectTrigger>
        <SelectContent position="item-aligned">
          <SelectGroup>
            <SelectLabel>Period</SelectLabel>
            {PERIOD_VALUES.map(({ value, label }) => {
              const locked = isFree && isPaidPeriod(value);
              return (
                <InlineSelectItem key={value} value={value} locked={locked}>
                  {label}
                  {locked && period !== value ? <InlineSelectItemLock /> : null}
                </InlineSelectItem>
              );
            })}
          </SelectGroup>
        </SelectContent>
      </Select>
      <UpgradeDialog
        open={upgradeOpen}
        onOpenChange={setUpgradeOpen}
        limit="data-retention"
      />
    </>
  );
}
