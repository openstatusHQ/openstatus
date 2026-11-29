"use client";

import {
  Select,
  SelectContent,
  SelectGroup,
  SelectLabel,
  SelectValue,
} from "@openstatus/ui/components/ui/select";
import { useState } from "react";

import {
  InlineSelectItem,
  InlineSelectItemLock,
  InlineSelectTrigger,
} from "@/components/common/inline/control";
import { UpgradeDialog } from "@/components/dialogs/upgrade";
import {
  defaultHistoryPeriod,
  HISTORY_PERIODS,
  type HistoryPeriod,
} from "@/data/uptime-history.client";

/**
 * How many months the history covers, as an inline sentence trigger like
 * `CalculationSelect`. Periods past the plan's `limit` open the upgrade dialog.
 */
export function PeriodSelect({
  value,
  limit,
  onValueChange,
}: {
  value: number;
  limit: number;
  /** null for the default period, so the search param drops out */
  onValueChange: (value: HistoryPeriod | null) => void;
}) {
  const [upgradeOpen, setUpgradeOpen] = useState(false);
  return (
    <>
      <Select
        value={String(value)}
        onValueChange={(next) => {
          const period = HISTORY_PERIODS.find((p) => String(p) === next);
          if (!period) return;
          if (period > limit) setUpgradeOpen(true);
          else {
            onValueChange(
              period === defaultHistoryPeriod(limit) ? null : period,
            );
          }
        }}
      >
        <InlineSelectTrigger>
          <SelectValue>last {value} months</SelectValue>
        </InlineSelectTrigger>
        <SelectContent position="item-aligned">
          <SelectGroup>
            <SelectLabel>Period</SelectLabel>
            {HISTORY_PERIODS.map((period) => {
              return (
                <InlineSelectItem
                  key={period}
                  value={String(period)}
                  locked={period > limit}
                >
                  Last {period} months
                  {period > limit ? <InlineSelectItemLock /> : null}
                </InlineSelectItem>
              );
            })}
          </SelectGroup>
        </SelectContent>
      </Select>
      <UpgradeDialog
        open={upgradeOpen}
        onOpenChange={setUpgradeOpen}
        limit="uptime-history"
      />
    </>
  );
}
