"use client";

import { Trend } from "@openstatus/icons";
import {
  type ChartConfig,
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
} from "@openstatus/ui/components/ui/chart";
import { useIsMobile } from "@openstatus/ui/hooks/use-mobile";
import { useQuery } from "@tanstack/react-query";
import { endOfDay } from "date-fns";
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts";

import {
  EmptyStateMedia,
  EmptyStateTitle,
} from "@/components/content/layout/empty-state";
import {
  type PERIODS,
  mapUptime,
  periodToFromDate,
  periodToInterval,
} from "@/data/metrics.client";
import { formatAxisTick, formatDateTime } from "@/lib/formatter";
import { useTRPC } from "@/lib/trpc/client";

import { ChartEmpty, ChartSkeleton } from "./empty";

/** Also feeds the legend in the strip of the card the chart sits in. */
export const chartBarUptimeConfig = {
  ok: {
    label: "Success",
    color: "var(--color-success)",
  },
  degraded: {
    label: "Degraded",
    color: "var(--color-warning)",
  },
  error: {
    label: "Error",
    color: "var(--color-destructive)",
  },
} satisfies ChartConfig;

export function ChartBarUptime({
  monitorId,
  period,
  type,
  regions,
}: {
  monitorId: string;
  period: (typeof PERIODS)[number];
  type: "http" | "tcp" | "dns" | "icmp" | "grpc";
  regions: string[] | undefined;
}) {
  const isMobile = useIsMobile();
  const trpc = useTRPC();
  const fromDate = periodToFromDate(period);
  const toDate = endOfDay(new Date());
  const interval = periodToInterval[period];

  const { data: uptime, isError } = useQuery(
    trpc.tinybird.uptime.queryOptions({
      monitorId,
      fromDate: fromDate.toISOString(),
      toDate: toDate.toISOString(),
      regions,
      interval,
      type,
      // 30d MV only retains 30 days; the 90d window needs the 90d uptime pipe
      period: period === "90d" ? "90d" : "30d",
    }),
  );

  if (!uptime) {
    return isError ? (
      <ChartEmpty height="sm">
        <EmptyStateMedia>
          <Trend />
        </EmptyStateMedia>
        <EmptyStateTitle>Couldn&apos;t load uptime</EmptyStateTitle>
      </ChartEmpty>
    ) : (
      <ChartSkeleton height="sm" />
    );
  }

  const refinedUptime = mapUptime(uptime);

  return (
    <ChartContainer config={chartBarUptimeConfig} className="h-[130px] w-full">
      <BarChart
        accessibilityLayer
        margin={{ top: 5, right: 5, bottom: 5, left: 0 }}
        data={refinedUptime}
        barCategoryGap={isMobile ? 0 : 2}
      >
        <CartesianGrid vertical={false} />
        <ChartTooltip
          cursor={false}
          content={
            <ChartTooltipContent
              indicator="dot"
              labelFormatter={(_, payload) =>
                formatDateTime(new Date(payload[0]?.payload.interval))
              }
            />
          }
        />
        <Bar dataKey="ok" stackId="a" fill="var(--color-ok)" />
        <Bar dataKey="error" stackId="a" fill="var(--color-error)" />
        <Bar dataKey="degraded" stackId="a" fill="var(--color-degraded)" />
        <YAxis
          domain={["dataMin", "dataMax"]}
          tickLine={false}
          axisLine={false}
          tickMargin={8}
          orientation="right"
        />
        <XAxis
          dataKey="interval"
          tickLine={false}
          tickMargin={8}
          minTickGap={10}
          axisLine={false}
          tickFormatter={(value) =>
            formatAxisTick(new Date(value), period, interval)
          }
        />
      </BarChart>
    </ChartContainer>
  );
}
