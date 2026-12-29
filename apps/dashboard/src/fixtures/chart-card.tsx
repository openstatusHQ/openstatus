"use client";

import { Trend } from "@openstatus/icons";
import { Stack } from "@openstatus/ui/components/custom/stack";

import { chartAreaTimingPhasesConfig } from "@/components/content/chart/area-timing-phases";
import {
  ChartBarPings,
  chartBarPingsConfig,
} from "@/components/content/chart/bar-pings";
import {
  ChartCard,
  ChartCardContent,
  ChartCardLegend,
  ChartCardMetrics,
} from "@/components/content/chart/card";
import { ChartEmpty, ChartSkeleton } from "@/components/content/chart/empty";
import {
  MetricStrip,
  MetricStripItem,
  MetricStripLabel,
  MetricStripRow,
  MetricStripValue,
} from "@/components/content/chart/metric-strip";
import {
  EmptyStateMedia,
  EmptyStateTitle,
} from "@/components/content/layout/empty-state";

const DAY = 24 * 60 * 60 * 1000;
const START = Date.UTC(2026, 0, 1);
const PINGS = Array.from({ length: 30 }, (_, i) => ({
  day: START + i * DAY,
  ok: 24 - (i % 7 === 3 ? 2 : 0),
  error: i % 7 === 3 ? 2 : 0,
}));

export function ChartCardFixture() {
  return (
    <Stack gap="4">
      <ChartCard>
        <ChartCardMetrics>
          <MetricStrip>
            <MetricStripRow>
              <MetricStripItem status="success">
                <MetricStripLabel>Received</MetricStripLabel>
                <MetricStripValue>712</MetricStripValue>
              </MetricStripItem>
              <MetricStripItem status="destructive" active>
                <MetricStripLabel>Missed</MetricStripLabel>
                <MetricStripValue>8</MetricStripValue>
              </MetricStripItem>
            </MetricStripRow>
          </MetricStrip>
        </ChartCardMetrics>
        <ChartCardContent>
          <ChartBarPings data={PINGS} />
        </ChartCardContent>
      </ChartCard>
      <ChartCard>
        <ChartCardContent>
          <ChartBarPings data={PINGS} />
        </ChartCardContent>
        <ChartCardLegend config={chartBarPingsConfig} />
      </ChartCard>
      <ChartCard>
        <ChartCardContent>
          <ChartEmpty height="sm">
            <EmptyStateMedia>
              <Trend />
            </EmptyStateMedia>
            <EmptyStateTitle>No pings in the last 30 days</EmptyStateTitle>
          </ChartEmpty>
        </ChartCardContent>
        <ChartCardLegend config={chartBarPingsConfig} />
      </ChartCard>
      <ChartCard>
        <ChartCardContent>
          <ChartSkeleton />
        </ChartCardContent>
        <ChartCardLegend config={chartAreaTimingPhasesConfig} />
      </ChartCard>
    </Stack>
  );
}
