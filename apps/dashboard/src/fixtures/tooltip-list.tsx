"use client";

import { Stack } from "@openstatus/ui/components/custom/stack";
import { Text } from "@openstatus/ui/components/custom/text";
import { Tooltip, TooltipTrigger } from "@openstatus/ui/components/ui/tooltip";

import { TooltipList } from "@/components/common/overlay/tooltip-list";

const ITEMS = Array.from({ length: 34 }, (_, i) => ({
  id: i,
  name:
    i === 2
      ? "A component whose name is far too long to fit on one line of a tooltip"
      : `Component ${i + 1}`,
}));

export function TooltipListFixture() {
  return (
    <Stack direction="row" gap="4">
      {[1, 10, 34].map((count) => (
        <Tooltip key={count}>
          <TooltipTrigger asChild>
            <Text size="xs">{count} listed</Text>
          </TooltipTrigger>
          <TooltipList items={ITEMS.slice(0, count)} />
        </Tooltip>
      ))}
    </Stack>
  );
}
