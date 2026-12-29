import type { ChartConfig } from "@openstatus/ui/components/ui/chart";

import { Card, cardStripClassName } from "@/components/common/card/card";
import { cn } from "@/lib/utils";

/**
 * The frame around one chart: its metric cells on top, the plot with its axes
 * flush to the frame, its legend in the strip below. See `docs/DESIGN.md`.
 */
export function ChartCard({
  className,
  ...props
}: React.ComponentProps<typeof Card>) {
  return (
    <Card
      data-slot="chart-card"
      className={cn("gap-0 overflow-hidden py-0", className)}
      {...props}
    />
  );
}

export function ChartCardContent({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="chart-card-content"
      className={cn(
        "p-3 sm:p-4",
        // a plot runs to the frame's edges: its own axes are the margin
        "has-data-[slot=chart]:px-0 has-data-[slot=chart]:pb-1",
        // the loading and empty slots keep the plot's footprint, so the card holds its height
        "has-data-[slot=chart-empty]:pb-1 has-data-[slot=chart-skeleton]:pb-1",
        className,
      )}
      {...props}
    />
  );
}

/** The metric strip that heads the chart, joined to the frame under one line. */
export function ChartCardMetrics({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="chart-card-metrics"
      className={cn(
        "border-b *:data-[slot=metric-strip]:rounded-none *:data-[slot=metric-strip]:border-0",
        className,
      )}
      {...props}
    />
  );
}

/**
 * The chart's legend, drawn from its config so it needs no plot: it stays put
 * while the chart loads or is empty.
 */
export function ChartCardLegend({
  config,
  className,
  ...props
}: Omit<React.ComponentProps<"ul">, "children"> & {
  // a color the strip can paint: it sits outside the chart, where `theme` and `--color-<key>` do not resolve
  config: Record<string, ChartConfig[string] & { color: string }>;
}) {
  return (
    <ul
      data-slot="chart-card-legend"
      className={cn(
        cardStripClassName,
        "text-muted-foreground flex-wrap gap-x-3 gap-y-1 text-xs",
        className,
      )}
      {...props}
    >
      {Object.entries(config).map(([key, item]) => (
        <li key={key} className="flex items-center gap-1.5">
          <span
            aria-hidden
            className="size-2 shrink-0 rounded-full"
            style={{ backgroundColor: item.color }}
          />
          {item.label}
        </li>
      ))}
    </ul>
  );
}
