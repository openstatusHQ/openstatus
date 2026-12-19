import { ChevronDown, ChevronUp } from "@openstatus/icons";
import { Skeleton } from "@openstatus/ui/components/ui/skeleton";
import { cn } from "@openstatus/ui/lib/utils";
import type React from "react";

import { HoverCardTimestamp } from "@/components/common/overlay/hover-card-timestamp";

export type MetricStatus = "success" | "warning" | "destructive" | "info";

type MetricStripItemProps = {
  status?: MetricStatus;
  /** Alarm-type counts only: `true` tints the item, `false` mutes its value. */
  active?: boolean;
};

/**
 * Summary metrics in one bordered box: columns when the strip is wide,
 * label/value lines when it is narrow, two per line once they fit.
 * A container query on the strip itself.
 */
export function MetricStrip({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="metric-strip"
      className={cn(
        // `bg-clip-padding`: the fill draws the gaps between cells, not a second
        // layer under the border, which a translucent `--border` would double
        "bg-border text-card-foreground @container grid gap-px overflow-hidden rounded-lg border bg-clip-padding",
        className,
      )}
      {...props}
    />
  );
}

export function MetricStripRow({
  label,
  className,
  children,
  ...props
}: React.ComponentProps<"div"> & {
  /** Within one strip, either every row has a label or none does. */
  label?: string;
}) {
  return (
    <div
      data-slot="metric-strip-row"
      role={label ? "group" : undefined}
      aria-label={label}
      className={cn(
        "grid gap-px @3xl:auto-cols-[minmax(0,1fr)] @3xl:grid-flow-col",
        "@min-[21rem]:@max-3xl:grid-cols-2",
        label && "@3xl:grid-cols-[6.5rem]",
        className,
      )}
      {...props}
    >
      {label ? (
        <span
          data-slot="metric-strip-row-label"
          aria-hidden
          className="text-muted-foreground bg-[color-mix(in_oklab,var(--color-muted)_50%,var(--color-card))] px-3 py-1.5 text-xs @min-[21rem]:@max-3xl:col-span-full @3xl:py-2"
        >
          {label}
        </span>
      ) : null}
      {children}
    </div>
  );
}

// a status tint outranks the plain fill, so hover and pressed deepen it instead of greying it
const itemClassName = cn(
  "group/metric-strip-item flex min-w-0 items-center justify-between gap-3 bg-(--metric-strip-tint,var(--metric-strip-fill,var(--color-card))) px-3 py-2.5",
  "[--metric-strip-mix:10%]",
  "@3xl:flex-col @3xl:items-start @3xl:justify-start @3xl:gap-1 @3xl:py-2",
  // two per line: an odd item out takes the whole line, so no cell stays empty
  "@min-[21rem]:@max-3xl:gap-2 @min-[21rem]:@max-3xl:[&:last-child:nth-child(odd_of_[data-slot=metric-strip-item])]:col-span-full",
  "data-[active=true]:data-[status=success]:[--metric-strip-tint:color-mix(in_oklab,var(--color-success)_var(--metric-strip-mix),var(--color-card))]",
  "data-[active=true]:data-[status=warning]:[--metric-strip-tint:color-mix(in_oklab,var(--color-warning)_var(--metric-strip-mix),var(--color-card))]",
  "data-[active=true]:data-[status=destructive]:[--metric-strip-tint:color-mix(in_oklab,var(--color-destructive)_var(--metric-strip-mix),var(--color-card))]",
  "data-[active=true]:data-[status=info]:[--metric-strip-tint:color-mix(in_oklab,var(--color-info)_var(--metric-strip-mix),var(--color-card))]",
);

export function MetricStripItem({
  status,
  active,
  className,
  ...props
}: React.ComponentProps<"div"> & MetricStripItemProps) {
  return (
    <div
      data-slot="metric-strip-item"
      data-status={status}
      data-active={active}
      className={cn(itemClassName, className)}
      {...props}
    />
  );
}

/** An item that filters or sorts; pass `aria-pressed` for its state. */
export function MetricStripButton({
  status,
  active,
  className,
  ...props
}: React.ComponentProps<"button"> & MetricStripItemProps) {
  return (
    <button
      type="button"
      data-slot="metric-strip-item"
      data-status={status}
      data-active={active}
      className={cn(
        itemClassName,
        "cursor-pointer text-left transition-colors outline-none",
        "hover:[--metric-strip-fill:var(--color-muted)] aria-pressed:[--metric-strip-fill:var(--color-muted)]",
        "hover:[--metric-strip-mix:15%] aria-pressed:[--metric-strip-mix:20%]",
        // inset: the strip clips anything drawn outside the item
        "focus-visible:ring-ring/50 focus-visible:ring-[3px] focus-visible:ring-inset",
        className,
      )}
      {...props}
    />
  );
}

export function MetricStripLabel({
  className,
  ...props
}: React.ComponentProps<"span">) {
  return (
    <span
      data-slot="metric-strip-label"
      className={cn(
        "text-muted-foreground max-w-full min-w-0 truncate text-sm",
        "before:mr-1.5 before:hidden before:size-2 before:rounded-full before:align-[0.05em] before:content-['']",
        "group-data-[status]/metric-strip-item:before:inline-block",
        "group-data-[status=success]/metric-strip-item:before:bg-success",
        "group-data-[status=warning]/metric-strip-item:before:bg-warning",
        "group-data-[status=destructive]/metric-strip-item:before:bg-destructive",
        "group-data-[status=info]/metric-strip-item:before:bg-info",
        "[&_svg]:ml-1.5 [&_svg]:inline-block [&_svg]:size-3.5 [&_svg]:align-[-0.125em]",
        // in a button the icon is its state: shown on hover, focus and when pressed
        "in-[button:not(:hover,:focus-visible,[aria-pressed=true])]:[&_svg]:hidden",
        className,
      )}
      {...props}
    />
  );
}

export function MetricStripValue({
  className,
  ...props
}: React.ComponentProps<"span">) {
  return (
    <span
      data-slot="metric-strip-value"
      className={cn(
        "font-commit-mono shrink-0 text-right text-base font-medium tracking-tight whitespace-nowrap tabular-nums",
        "@3xl:max-w-full @3xl:shrink @3xl:text-left @3xl:whitespace-normal",
        // flex, so the trend can sit before the value and values share the right edge
        "@max-3xl:inline-flex @max-3xl:items-baseline",
        "group-data-[active=false]/metric-strip-item:text-muted-foreground",
        className,
      )}
      {...props}
    />
  );
}

export function MetricStripUnit({
  className,
  ...props
}: React.ComponentProps<"small">) {
  return (
    <small
      data-slot="metric-strip-unit"
      className={cn(
        "text-muted-foreground ml-0.5 text-xs font-normal",
        className,
      )}
      {...props}
    />
  );
}

export function MetricStripAside({
  className,
  wide,
  below,
  ...props
}: React.ComponentProps<"small"> & {
  /** Only shown while the strip is laid out in columns. */
  wide?: boolean;
  /** In columns, on its own line under the value instead of beside it. */
  below?: boolean;
}) {
  return (
    <small
      data-slot="metric-strip-aside"
      className={cn(
        "text-muted-foreground ml-1.5 text-xs font-normal",
        "[&>[data-slot=badge]]:align-middle",
        wide && (below ? "hidden @3xl:block" : "hidden @3xl:inline"),
        below && "@3xl:ml-0 @3xl:truncate",
        className,
      )}
      {...props}
    />
  );
}

/** A time as the value, with the full timestamp on hover; children are the label. */
export function MetricStripTime({
  date,
  className,
  ...props
}: Omit<React.ComponentProps<"time">, "dateTime"> & { date: Date }) {
  return (
    <HoverCardTimestamp date={date} side="bottom">
      <time
        data-slot="metric-strip-time"
        dateTime={date.toISOString()}
        // focusable so the hover card opens from the keyboard
        tabIndex={0}
        className={cn(
          "focus-visible:ring-ring/50 rounded-sm tabular-nums outline-none focus-visible:ring-[3px]",
          className,
        )}
        {...props}
      />
    </HoverCardTimestamp>
  );
}

/**
 * Trend against the previous period; `value` is current ÷ previous, so the
 * chevron always points the way the metric moved. `higherIsBetter` only
 * decides the color (uptime: a rise is good; latency, errors: a rise is bad).
 * Nothing at 0%.
 */
export function MetricStripTrend({
  value,
  decimal = 1,
  higherIsBetter = false,
  className,
  ...props
}: Omit<React.ComponentProps<"span">, "children"> & {
  value: number;
  decimal?: number;
  higherIsBetter?: boolean;
}) {
  const round = 10 ** decimal;
  const percentage = Math.round((value - 1) * 100 * round) / round;

  if (percentage === 0) return null;

  const isUp = percentage > 0;
  const isBetter = isUp === higherIsBetter;
  const Icon = isUp ? ChevronUp : ChevronDown;

  return (
    <span
      data-slot="metric-strip-trend"
      className={cn(
        "ml-1.5 text-xs font-normal whitespace-nowrap",
        "@max-3xl:-order-1 @max-3xl:mr-1.5 @max-3xl:ml-0",
        isBetter ? "text-success" : "text-destructive",
        className,
      )}
      {...props}
    >
      <Icon
        aria-hidden
        className="mr-px inline-block size-3 align-[-0.125em]"
      />
      <span className="sr-only">{isUp ? "up " : "down "}</span>
      {Math.abs(percentage)}%
      <span className="sr-only"> from the previous period</span>
    </span>
  );
}

/** Takes the value's place; as tall as its line, so loading keeps the height. */
export function MetricStripSkeleton({
  className,
  ...props
}: React.ComponentProps<typeof Skeleton>) {
  return (
    <Skeleton
      data-slot="metric-strip-skeleton"
      className={cn("h-6 w-12 shrink-0", className)}
      {...props}
    />
  );
}
