import { cn } from "@openstatus/ui/lib/utils";
import { type VariantProps, cva } from "class-variance-authority";

import { StatusDot } from "@/components/common/status/dot";
import {
  MetricStripButton,
  MetricStripRow,
  MetricStripValue,
} from "@/components/content/chart/metric-strip";

/** One button per month, newest first; past twelve they wrap into rows of twelve. */
export function MonthStripRow({
  count,
  className,
  ...props
}: React.ComponentProps<typeof MetricStripRow> & { count: number }) {
  return (
    <MetricStripRow
      className={cn(
        count > 12 && "@3xl:grid-flow-row @3xl:grid-cols-12",
        className,
      )}
      {...props}
    />
  );
}

export function MonthStripButton({
  className,
  ...props
}: React.ComponentProps<typeof MetricStripButton>) {
  return (
    <MetricStripButton className={cn("flex-wrap", className)} {...props} />
  );
}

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

/** The month's bar, wide strips only. `ratio` is 0 to 1 of the tallest month; null leaves the baseline empty. */
export function MonthStripBar({
  ratio,
  selected,
  className,
  ...props
}: Omit<React.ComponentProps<"span">, "children"> & {
  ratio: number | null;
  selected?: boolean;
}) {
  return (
    <span
      data-slot="month-strip-bar"
      aria-hidden
      className={cn(
        "hidden h-8 w-full items-end border-b @3xl:flex",
        className,
      )}
      {...props}
    >
      {ratio !== null ? (
        <span
          className={cn(
            "w-full rounded-t-xs",
            selected ? "bg-foreground/70" : "bg-foreground/15",
          )}
          style={{ height: `${Math.max(6, ratio * 100)}%` }}
        />
      ) : null}
    </span>
  );
}

export function MonthStripValue({
  className,
  ...props
}: React.ComponentProps<typeof MetricStripValue>) {
  return <MetricStripValue className={cn("text-sm", className)} {...props} />;
}

/**
 * One `HistoryDot size="sm"` per event of the month, on the button's last
 * line; `inline` puts them inside a `MonthStripValue`, after the figure,
 * and only while the strip is laid out in columns.
 */
export function MonthStripDots({
  className,
  inline,
  ...props
}: React.ComponentProps<"span"> & { inline?: boolean }) {
  return (
    <span
      data-slot="month-strip-dots"
      aria-hidden
      className={cn(
        inline
          ? "ml-1.5 hidden gap-0.5 self-center align-middle @3xl:inline-flex"
          : "order-last flex h-1.5 basis-full flex-wrap gap-0.5 overflow-hidden @3xl:basis-auto",
        className,
      )}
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

export function HistoryLegend({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="history-legend"
      className={cn(
        "text-muted-foreground flex flex-wrap items-center gap-x-4 gap-y-1 text-xs",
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
      <span className="font-mono text-[11px] uppercase">{label}</span>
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

/**
 * One neutral bar per month, 6px each: height is the only signal, since the
 * customer's target is unknown. A null value is a dashed baseline.
 */
export function HistoryBars({
  values,
  selected,
  className,
  ...props
}: Omit<React.ComponentProps<"span">, "children"> & {
  values: (number | null)[];
  selected: number;
}) {
  const max = Math.max(1, ...values.map((v) => v ?? 0));
  return (
    <span
      data-slot="history-bars"
      aria-hidden
      className={cn("flex h-4 items-end gap-px", className)}
      style={{ width: values.length * 6 }}
      {...props}
    >
      {values.map((v, i) =>
        v === null ? (
          <span
            key={i}
            className="border-border flex-1 border-b border-dashed"
          />
        ) : (
          <span
            key={i}
            className={cn(
              "flex-1 rounded-[1px]",
              i === selected ? "bg-foreground/70" : "bg-foreground/15",
            )}
            style={{ height: `${Math.max(8, (v / max) * 100)}%` }}
          />
        ),
      )}
    </span>
  );
}

const FIGURE_SHOW = {
  always: "",
  sm: "hidden sm:inline",
  wide: "hidden @3xl:inline",
} as const;

const FIGURE_TONE = {
  foreground: "",
  muted: "text-muted-foreground",
  faint: "text-muted-foreground/50",
} as const;

/** A mono figure trailing a row; `column` right-aligns it in a fixed width so rows line up. */
export function HistoryFigure({
  show = "always",
  tone = "foreground",
  column,
  className,
  ...props
}: React.ComponentProps<"span"> & {
  show?: keyof typeof FIGURE_SHOW;
  tone?: keyof typeof FIGURE_TONE;
  column?: boolean;
}) {
  return (
    <span
      data-slot="history-figure"
      className={cn(
        "font-mono text-xs tabular-nums",
        column && "w-16 text-right",
        FIGURE_TONE[tone],
        FIGURE_SHOW[show],
        className,
      )}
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
