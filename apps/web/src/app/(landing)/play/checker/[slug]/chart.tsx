"use client";

import { formatRegionCode, getRegionInfo } from "@openstatus/regions";
import { Text } from "@openstatus/ui/components/custom/text";
import {
  type ChartConfig,
  ChartTooltip,
} from "@openstatus/ui/components/ui/chart";
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts";

import {
  ToolChart,
  ToolChartAxisTick,
  ToolChartHeader,
  ToolChartLegend,
  ToolChartLegendItem,
  ToolChartPlot,
  ToolChartSwatch,
  ToolChartTitle,
  ToolChartTooltipContent,
  ToolChartTooltipLabel,
  ToolChartTooltipTotal,
  ToolChartTooltipValue,
} from "@/components/content/tool/chart";
import { ToolButton } from "@/components/content/tool/form";

import {
  type CachedRegionChecker,
  getTimingPhases,
} from "../../../../../lib/checker/utils";

const chartConfig = {
  dns: { label: "DNS", color: "var(--chart-1)" },
  connection: { label: "Connection", color: "var(--chart-2)" },
  tls: { label: "TLS", color: "var(--chart-3)" },
  ttfb: { label: "TTFB", color: "var(--chart-4)" },
} satisfies ChartConfig;

const PHASES = Object.keys(chartConfig) as (keyof typeof chartConfig)[];

interface ChartProps {
  checks: CachedRegionChecker["checks"];
  desc: boolean;
  onToggleSort: () => void;
}

export function Chart({ checks, desc, onToggleSort }: ChartProps) {
  // `transfer` is left out: the checker stops its latency clock when the
  // response headers land, before the body is read. sorts on the stacked
  // total rather than `check.latency` — the two disagree whenever a checker
  // reports phases that don't add up to its round-trip
  const chartData = checks
    .map((check) => {
      const { dns, connection, tls, ttfb } = getTimingPhases(check.timing);
      return {
        region: check.region,
        total: dns + connection + tls + ttfb,
        dns,
        connection,
        tls,
        ttfb,
      };
    })
    .sort((a, b) => (desc ? b.total - a.total : a.total - b.total));

  return (
    <ToolChart>
      <ToolChartHeader>
        <ToolChartTitle>
          latency by region <Text tone="muted">— {checks.length} regions</Text>
        </ToolChartTitle>
        <ToolButton variant="ghost" onClick={onToggleSort}>
          <Text tone="muted">sorted by</Text> latency{" "}
          <Text aria-hidden="true">{desc ? "↓" : "↑"}</Text>
        </ToolButton>
      </ToolChartHeader>
      <ToolChartPlot config={chartConfig}>
        <BarChart
          accessibilityLayer
          data={chartData}
          margin={{ top: 8, right: 0, bottom: 0, left: 0 }}
        >
          <CartesianGrid vertical={false} strokeDasharray="4 4" />
          <XAxis
            dataKey="region"
            tickLine={false}
            axisLine={false}
            interval={0}
            height={64}
            tickMargin={8}
            tick={<ToolChartAxisTick format={formatTick} />}
          />
          <YAxis
            mirror
            orientation="right"
            tickLine={false}
            axisLine={false}
            width={44}
            tickCount={5}
            tickFormatter={(value) => `${value}ms`}
          />
          <ChartTooltip
            content={
              <ToolChartTooltipContent
                labelFormatter={(label) => {
                  const region = getRegionInfo(String(label));
                  return (
                    <ToolChartTooltipLabel>
                      <Text>{region.location}</Text>
                      <Text tone="muted">{formatRegionCode(label)}</Text>
                    </ToolChartTooltipLabel>
                  );
                }}
                formatter={(value, name, item, index) => (
                  <>
                    <ToolChartSwatch color={`var(--color-${name})`} />
                    {chartConfig[name as keyof typeof chartConfig]?.label ||
                      name}
                    <ToolChartTooltipValue
                      value={formatMs(Number(value))}
                      unit="ms"
                    />
                    {index === PHASES.length - 1 ? (
                      <ToolChartTooltipTotal>
                        latency
                        <ToolChartTooltipValue
                          value={formatMs(item.payload.total)}
                          unit="ms"
                        />
                      </ToolChartTooltipTotal>
                    ) : null}
                  </>
                )}
              />
            }
          />
          {PHASES.map((phase) => (
            <Bar
              key={phase}
              dataKey={phase}
              stackId="a"
              fill={`var(--color-${phase})`}
              fillOpacity={0.6}
              activeBar={{ fillOpacity: 1 }}
              isAnimationActive={false}
            />
          ))}
        </BarChart>
      </ToolChartPlot>
      <ToolChartLegend>
        {PHASES.map((phase) => (
          <ToolChartLegendItem key={phase} color={chartConfig[phase].color}>
            {chartConfig[phase].label}
          </ToolChartLegendItem>
        ))}
      </ToolChartLegend>
    </ToolChart>
  );
}

function formatMs(value: number) {
  return Intl.NumberFormat("en-US", { maximumFractionDigits: 0 }).format(value);
}

/** Region codes are rotated to fit ~30 regions on the axis. */
function formatTick(value: string) {
  const code = formatRegionCode(value);
  return code.length > 8 ? `${code.slice(0, 7)}…` : code;
}
