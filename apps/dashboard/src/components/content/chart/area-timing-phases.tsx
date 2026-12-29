"use client";

import { Trend } from "@openstatus/icons";
import {
  type ChartConfig,
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
} from "@openstatus/ui/components/ui/chart";
import { useQuery } from "@tanstack/react-query";
import { endOfDay } from "date-fns";
import {
  Area,
  AreaChart,
  CartesianGrid,
  Label,
  ReferenceLine,
  XAxis,
  YAxis,
} from "recharts";

import {
  EmptyStateDescription,
  EmptyStateMedia,
  EmptyStateTitle,
} from "@/components/content/layout/empty-state";
import {
  type INTERVALS,
  type PERCENTILES,
  type PERIODS,
  mapTimingPhases,
  periodToFromDate,
} from "@/data/metrics.client";
import { formatAxisTick, formatDateTime } from "@/lib/formatter";
import { useTRPC } from "@/lib/trpc/client";

import { ChartEmpty, ChartSkeleton } from "./empty";
import { computeLatencyYAxisDomain } from "./latency-domain";
import { ChartTooltipNumber, ChartTooltipNumberRaw } from "./tooltip-number";

/** Also feeds the legend in the strip of the card the chart sits in. */
export const chartAreaTimingPhasesConfig = {
  dns: {
    label: "DNS",
    color: "var(--chart-1)",
  },
  connect: {
    label: "Connect",
    color: "var(--chart-2)",
  },
  tls: {
    label: "TLS",
    color: "var(--chart-3)",
  },
  ttfb: {
    label: "TTFB",
    color: "var(--chart-4)",
  },
  transfer: {
    label: "Transfer",
    color: "var(--chart-5)",
  },
} satisfies ChartConfig;

// TODO: create new pipes for timing phase metrics

export function ChartAreaTimingPhases({
  monitorId,
  degradedAfter,
  period,
  percentile,
  interval,
  type,
  regions,
}: {
  monitorId: string;
  degradedAfter: number | null;
  period: (typeof PERIODS)[number];
  percentile: (typeof PERCENTILES)[number];
  interval: (typeof INTERVALS)[number];
  regions: string[] | undefined;
  type: "http";
}) {
  const trpc = useTRPC();
  const fromDate = periodToFromDate(period);
  const toDate = endOfDay(new Date());

  const { data: timingPhases, isError } = useQuery(
    trpc.tinybird.metricsTimingPhases.queryOptions({
      monitorId,
      period,
      type,
      interval,
      regions,
      fromDate: fromDate.toISOString(),
      toDate: toDate.toISOString(),
    }),
  );

  if (!timingPhases) {
    return isError ? (
      <ChartEmpty>
        <EmptyStateMedia>
          <Trend />
        </EmptyStateMedia>
        <EmptyStateTitle>Couldn&apos;t load timing phases</EmptyStateTitle>
        <EmptyStateDescription>
          Try again in a moment or pick another period.
        </EmptyStateDescription>
      </ChartEmpty>
    ) : (
      <ChartSkeleton />
    );
  }

  const refinedTimingPhases = mapTimingPhases(timingPhases, percentile);

  return (
    <ChartContainer
      config={chartAreaTimingPhasesConfig}
      className="h-[250px] w-full"
    >
      <AreaChart
        accessibilityLayer
        data={refinedTimingPhases}
        margin={{ top: 5, right: 5, bottom: 5, left: 0 }}
      >
        <CartesianGrid vertical={false} />
        <XAxis
          dataKey="timestamp"
          tickLine={false}
          axisLine={false}
          tickMargin={8}
          tickFormatter={(value) =>
            formatAxisTick(new Date(value), period, interval)
          }
        />
        <ChartTooltip
          cursor={false}
          content={
            <ChartTooltipContent
              indicator="dot"
              labelFormatter={(_, payload) =>
                formatDateTime(new Date(payload[0]?.payload.timestamp))
              }
              formatter={(value, name, item) => {
                // the top of the stack closes with the sum
                if (name !== "transfer") {
                  return (
                    <ChartTooltipNumber
                      chartConfig={chartAreaTimingPhasesConfig}
                      value={value}
                      name={name}
                    />
                  );
                }

                const total =
                  item.payload?.dns +
                  item.payload?.connect +
                  item.payload?.tls +
                  item.payload?.ttfb +
                  item.payload?.transfer;

                return (
                  <>
                    <ChartTooltipNumber
                      chartConfig={chartAreaTimingPhasesConfig}
                      value={value}
                      name={name}
                    />
                    <ChartTooltipNumberRaw
                      value={total}
                      label="Total"
                      className="text-foreground flex h-0 basis-full items-center border-t text-xs font-medium"
                    />
                  </>
                );
              }}
            />
          }
        />
        <Area
          dataKey="dns"
          type="monotone"
          fill="var(--color-dns)"
          fillOpacity={0.4}
          stroke="var(--color-dns)"
          stackId="a"
        />
        <Area
          dataKey="connect"
          type="monotone"
          fill="var(--color-connect)"
          fillOpacity={0.4}
          stroke="var(--color-connect)"
          stackId="a"
        />
        <Area
          dataKey="tls"
          type="monotone"
          fill="var(--color-tls)"
          fillOpacity={0.4}
          stroke="var(--color-tls)"
          stackId="a"
        />
        <Area
          dataKey="ttfb"
          type="monotone"
          fill="var(--color-ttfb)"
          fillOpacity={0.4}
          stroke="var(--color-ttfb)"
          stackId="a"
        />
        <Area
          dataKey="transfer"
          type="monotone"
          fill="var(--color-transfer)"
          fillOpacity={0.4}
          stroke="var(--color-transfer)"
          stackId="a"
        />
        {degradedAfter ? (
          <ReferenceLine
            y={degradedAfter}
            stroke="var(--warning)"
            strokeDasharray="3 3"
          >
            <Label
              value="Degraded"
              position="insideBottomRight"
              fill="var(--warning)"
            />
          </ReferenceLine>
        ) : null}
        <YAxis
          domain={[
            "dataMin",
            // show the degraded line unless it would squash the series below half height
            (dataMax: number) =>
              computeLatencyYAxisDomain(dataMax, degradedAfter),
          ]}
          tickLine={false}
          axisLine={false}
          tickMargin={8}
          orientation="right"
          tickFormatter={(value) => `${value}ms`}
        />
      </AreaChart>
    </ChartContainer>
  );
}
