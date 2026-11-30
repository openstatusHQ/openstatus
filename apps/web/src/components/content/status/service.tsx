import type { ChartConfig } from "@openstatus/ui/components/ui/chart";
import { ChartContainer } from "@openstatus/ui/components/ui/chart";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@openstatus/ui/components/ui/collapsible";
import { SelectTrigger } from "@openstatus/ui/components/ui/select";
import { cn } from "@openstatus/ui/lib/utils";
import { type VariantProps, cva } from "class-variance-authority";
import Link from "next/link";
import type React from "react";

export function StatusRowList({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="status-row-list"
      className={cn(
        "border-border bg-border [&>*]:bg-background grid grid-cols-1 gap-px border bg-clip-padding",
        className,
      )}
      {...props}
    />
  );
}

const ROW_LAYOUT = {
  split: "grid-cols-[minmax(0,1fr)_auto] gap-y-0.5",
  incident:
    "grid-cols-[4.5rem_minmax(0,1fr)_auto] sm:grid-cols-[4.5rem_minmax(0,1fr)_6rem_5rem]",
} as const;

/** A linked row of a `StatusRowList`. `external` opens the provider's page in a new tab. */
export function StatusRow({
  href,
  external,
  layout = "split",
  children,
}: {
  href: string;
  external?: boolean;
  layout?: keyof typeof ROW_LAYOUT;
  children: React.ReactNode;
}) {
  const className = cn(
    "hover:bg-muted! grid items-center gap-x-4 px-3 py-2 no-underline! transition-colors duration-150 motion-reduce:transition-none",
    ROW_LAYOUT[layout],
  );
  if (external) {
    return (
      <a
        data-slot="status-row"
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        className={className}
      >
        {children}
      </a>
    );
  }
  return (
    <Link
      data-slot="status-row"
      prefetch={false}
      href={href}
      className={className}
    >
      {children}
    </Link>
  );
}

/** The second line of a split row, under both columns. */
export function StatusRowDetail({
  className,
  ...props
}: React.ComponentProps<"span">) {
  return (
    <span
      data-slot="status-row-detail"
      className={cn("text-muted-foreground col-span-2 text-sm", className)}
      {...props}
    />
  );
}

/** The group prefix of a component name, dropped on small screens. */
export function StatusRowGroup({
  className,
  ...props
}: React.ComponentProps<"span">) {
  return (
    <span
      data-slot="status-row-group"
      className={cn("text-muted-foreground hidden sm:inline", className)}
      {...props}
    />
  );
}

function impactTone(impact: string | undefined): string {
  switch (impact) {
    case "critical":
    case "major":
      return "text-destructive";
    case "minor":
      return "text-warning";
    case "maintenance":
      return "text-info";
    default:
      return "text-muted-foreground";
  }
}

export function StatusRowImpact({ impact }: { impact?: string }) {
  return (
    <span
      data-slot="status-row-impact"
      className={cn("hidden text-xs sm:inline", impactTone(impact))}
    >
      {impact && impact !== "none" ? impact : "incident"}
    </span>
  );
}

export function StatusMoreLink({
  className,
  ...props
}: React.ComponentProps<"a">) {
  return (
    <a
      data-slot="status-more-link"
      className={cn(
        "text-muted-foreground hover:text-foreground m-0 text-sm underline underline-offset-4",
        className,
      )}
      {...props}
    />
  );
}

export function StatusNotice({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="status-notice"
      className={cn(
        "border-warning/30 bg-warning/10 text-warning border px-3 py-2 text-sm",
        className,
      )}
      {...props}
    />
  );
}

export function StatusChipList({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="status-chip-list"
      className={cn(
        "text-muted-foreground flex flex-wrap gap-2 text-xs",
        className,
      )}
      {...props}
    />
  );
}

export function StatusChip({
  className,
  ...props
}: React.ComponentProps<"span">) {
  return (
    <span
      data-slot="status-chip"
      className={cn("inline-flex border px-2 py-0.5", className)}
      {...props}
    />
  );
}

/** The one-row bar chart of daily user reports. */
export function StatusReportsChart({
  config,
  children,
}: {
  config: ChartConfig;
  children: React.ComponentProps<typeof ChartContainer>["children"];
}) {
  return (
    <ChartContainer config={config} className="h-9 w-full">
      {children}
    </ChartContainer>
  );
}

export function StatusReportBox({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="status-report-box"
      className={cn(
        "not-prose bg-muted/20 flex flex-col gap-3 border p-3 lg:flex-row lg:items-center lg:justify-between",
        className,
      )}
      {...props}
    />
  );
}

export function StatusReportActions({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="status-report-actions"
      className={cn("flex flex-wrap items-center gap-2 lg:shrink-0", className)}
      {...props}
    />
  );
}

export function StatusReportSelectTrigger({
  className,
  ...props
}: React.ComponentProps<typeof SelectTrigger>) {
  return (
    <SelectTrigger
      className={cn("w-[200px] rounded-none", className)}
      {...props}
    />
  );
}

export function ComponentGroup({
  className,
  ...props
}: React.ComponentProps<typeof Collapsible>) {
  return (
    <Collapsible className={cn("border-border border", className)} {...props} />
  );
}

export function ComponentGroupTrigger({
  className,
  ...props
}: React.ComponentProps<typeof CollapsibleTrigger>) {
  return (
    <CollapsibleTrigger
      className={cn(
        "flex w-full items-center justify-between gap-3 px-3 py-2 text-left",
        className,
      )}
      {...props}
    />
  );
}

export function ComponentGroupLabel({
  className,
  ...props
}: React.ComponentProps<"span">) {
  return (
    <span
      data-slot="component-group-label"
      className={cn("flex items-center gap-2 text-sm font-medium", className)}
      {...props}
    />
  );
}

const summaryVariants = cva("shrink-0 text-xs", {
  variants: {
    tone: {
      muted: "text-muted-foreground",
      destructive: "text-destructive",
      info: "text-info",
    },
  },
  defaultVariants: { tone: "muted" },
});

export function ComponentGroupSummary({
  className,
  tone,
  ...props
}: React.ComponentProps<"span"> & VariantProps<typeof summaryVariants>) {
  return (
    <span
      data-slot="component-group-summary"
      className={cn(summaryVariants({ tone }), className)}
      {...props}
    />
  );
}

export function ComponentGroupContent({
  className,
  ...props
}: React.ComponentProps<typeof CollapsibleContent>) {
  return (
    <CollapsibleContent className={cn("px-3 pb-2", className)} {...props} />
  );
}

export function ComponentItem({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="component-item"
      className={cn(
        "border-border/50 flex flex-col gap-1 border-b py-2 last:border-b-0",
        className,
      )}
      {...props}
    />
  );
}

/** The component name: a link to its own page when `href` is set. */
export function ComponentItemName({
  href,
  children,
}: {
  href?: string;
  children: React.ReactNode;
}) {
  if (!href) return <span className="text-sm font-medium">{children}</span>;
  return (
    <a className="text-sm font-medium hover:underline" href={href}>
      {children}
    </a>
  );
}

/** Squares off the bars of the `StatusBar` it wraps. */
export function ComponentItemBars({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="component-item-bars"
      className={cn(
        "[&_[data-slot=status-bar-item]]:rounded-none [&_[data-slot=status-bar-item]>div]:rounded-none [&_[data-slot=status-bar-item]>div>div]:rounded-none",
        className,
      )}
      {...props}
    />
  );
}
