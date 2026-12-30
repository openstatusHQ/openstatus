import { Trend } from "@openstatus/icons";
import { Stack } from "@openstatus/ui/components/custom/stack";

import { ChartEmpty, ChartSkeleton } from "@/components/content/chart/empty";
import {
  EmptyStateMedia,
  EmptyStateTitle,
} from "@/components/content/layout/empty-state";

export function ChartEmptyFixture() {
  return (
    <Stack gap="4">
      <ChartSkeleton height="sm" />
      <ChartEmpty height="sm">
        <EmptyStateMedia>
          <Trend />
        </EmptyStateMedia>
        <EmptyStateTitle>Couldn&apos;t load latency</EmptyStateTitle>
      </ChartEmpty>
      <ChartSkeleton />
    </Stack>
  );
}
