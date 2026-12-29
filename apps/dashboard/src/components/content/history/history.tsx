import { cn } from "@openstatus/ui/lib/utils";
import { type VariantProps, cva } from "class-variance-authority";

import { cardStripClassName } from "@/components/common/card/card";
import { StatusDot } from "@/components/common/status/dot";

/** After the month name, where the strip crosses into an older year. */
export function MonthStripYear({
  className,
  ...props
}: React.ComponentProps<"span">) {
  return (
    <span
      data-slot="month-strip-year"
      className={cn("ml-1 text-xs", className)}
      {...props}
    />
  );
}

const dotVariants = cva("", {
  variants: {
    kind: {
      incident: "bg-destructive",
      report: "bg-warning",
      maintenance: "bg-info",
      // hollow: the monitor's own window, apart from the page's solid maintenance
      window: "border-info border-[1.5px] bg-transparent",
      excused: "bg-muted-foreground/50",
    },
  },
});

/** One look per kind of history entry, shared by rows, month dots and the legend. */
export function HistoryDot({
  kind,
  ...props
}: Omit<React.ComponentProps<typeof StatusDot>, "variant" | "className"> & {
  kind: NonNullable<VariantProps<typeof dotVariants>["kind"]>;
}) {
  return <StatusDot className={dotVariants({ kind })} {...props} />;
}

/** `strip`: the legend is the footer that closes a calendar's frame. */
export function HistoryLegend({
  className,
  strip,
  ...props
}: React.ComponentProps<"div"> & { strip?: boolean }) {
  return (
    <div
      data-slot="history-legend"
      className={cn(
        "text-muted-foreground flex flex-wrap items-center gap-x-4 gap-y-1 text-xs",
        strip && cn(cardStripClassName, "rounded-b-lg"),
        className,
      )}
      {...props}
    />
  );
}

/** `divided` draws a rule before the label, for every group but the first. */
export function HistoryLegendGroup({
  label,
  divided,
  className,
  children,
  ...props
}: React.ComponentProps<"span"> & { label: string; divided?: boolean }) {
  return (
    <span
      data-slot="history-legend-group"
      className={cn("flex flex-wrap items-center gap-x-3 gap-y-1", className)}
      {...props}
    >
      {divided ? <span aria-hidden className="bg-border h-3 w-px" /> : null}
      <span className="font-mono">{label}</span>
      {children}
    </span>
  );
}

export function HistoryLegendItem({
  className,
  ...props
}: React.ComponentProps<"span">) {
  return (
    <span
      data-slot="history-legend-item"
      className={cn("flex items-center gap-1.5", className)}
      {...props}
    />
  );
}

/** What each source recorded on one day, for a calendar day card. */
export function DayBreakdown({
  className,
  ...props
}: React.ComponentProps<"dl">) {
  return (
    <dl
      data-slot="day-breakdown"
      className={cn(
        "grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs",
        className,
      )}
      {...props}
    />
  );
}

/** `active` is the source the calendar is showing; the others read muted. */
export function DayBreakdownRow({
  label,
  active,
  className,
  children,
  ...props
}: React.ComponentProps<"div"> & { label: string; active?: boolean }) {
  return (
    <div
      data-slot="day-breakdown-row"
      className={cn(
        "col-span-2 grid grid-cols-subgrid",
        !active && "text-muted-foreground",
        className,
      )}
      {...props}
    >
      <dt className={cn(active && "font-medium")}>{label}</dt>
      <dd className="text-right font-mono tabular-nums">{children}</dd>
    </div>
  );
}
