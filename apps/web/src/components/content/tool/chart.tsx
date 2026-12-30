"use client";

import {
  ChartContainer,
  ChartTooltipContent,
} from "@openstatus/ui/components/ui/chart";

import { cn } from "@/lib/utils";

export function ToolChart(props: React.ComponentProps<"div">) {
  return (
    <div data-slot="tool-chart" className="border-border border" {...props} />
  );
}

export function ToolChartHeader(props: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="tool-chart-header"
      className="border-border flex flex-wrap items-center justify-between gap-x-2 border-b"
      {...props}
    />
  );
}

export function ToolChartTitle(props: React.ComponentProps<"div">) {
  return <div data-slot="tool-chart-title" className="px-3 py-2" {...props} />;
}

const HEIGHT = { lg: "h-[420px]" } as const;

/** The plot in its own horizontal scroller, so a narrow screen keeps every bar readable. */
export function ToolChartPlot({
  height = "lg",
  ...props
}: Omit<React.ComponentProps<typeof ChartContainer>, "className"> & {
  height?: keyof typeof HEIGHT;
}) {
  return (
    <div data-slot="tool-chart-plot" className="overflow-x-auto p-3">
      <div className="min-w-2xl">
        <ChartContainer
          className={cn("aspect-auto w-full", HEIGHT[height])}
          {...props}
        />
      </div>
    </div>
  );
}

export function ToolChartLegend(props: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="tool-chart-legend"
      className="border-border flex flex-wrap items-center gap-4 border-t px-3 py-2"
      {...props}
    />
  );
}

export function ToolChartSwatch({ color }: { color: string }) {
  return (
    <div
      data-slot="tool-chart-swatch"
      className="size-3 shrink-0"
      style={{ backgroundColor: color }}
    />
  );
}

export function ToolChartLegendItem({
  color,
  children,
}: {
  color: string;
  children: React.ReactNode;
}) {
  return (
    <div data-slot="tool-chart-legend-item" className="flex items-center gap-2">
      <ToolChartSwatch color={color} />
      <span className="text-muted-foreground">{children}</span>
    </div>
  );
}

export function ToolChartTooltipContent(
  props: Omit<React.ComponentProps<typeof ChartTooltipContent>, "className">,
) {
  return (
    <ChartTooltipContent
      className="min-w-56 gap-3 rounded-none p-3 text-sm"
      {...props}
    />
  );
}

export function ToolChartTooltipLabel(props: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="tool-chart-tooltip-label"
      className="flex items-center justify-between gap-4"
      {...props}
    />
  );
}

export function ToolChartTooltipValue({
  value,
  unit,
}: {
  value: string;
  unit: string;
}) {
  return (
    <div
      data-slot="tool-chart-tooltip-value"
      className="text-foreground ml-auto flex items-baseline gap-0.5 font-medium tabular-nums"
    >
      {value}
      <span className="text-muted-foreground font-normal">{unit}</span>
    </div>
  );
}

/** The sum under the series of a stacked tooltip. */
export function ToolChartTooltipTotal(props: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="tool-chart-tooltip-total"
      className="border-border text-foreground mt-1 flex basis-full items-center border-t pt-3 font-medium"
      {...props}
    />
  );
}

/** An x-axis tick turned upright, to fit a few dozen categories. */
export function ToolChartAxisTick({
  x,
  y,
  payload,
  format,
}: {
  x?: number;
  y?: number;
  payload?: { value: string };
  format: (value: string) => string;
}) {
  if (!payload) return null;
  return (
    <g transform={`translate(${x},${y})`}>
      <text
        x={0}
        y={0}
        dy={4}
        textAnchor="end"
        transform="rotate(-90)"
        className="fill-muted-foreground text-[10px]"
      >
        {format(payload.value)}
      </text>
    </g>
  );
}
