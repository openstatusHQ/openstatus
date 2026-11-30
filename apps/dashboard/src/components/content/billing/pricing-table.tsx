"use client";

import { ChevronRight } from "@openstatus/icons";
import { Badge } from "@openstatus/ui/components/ui/badge";
import {
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@openstatus/ui/components/ui/table";
import { Tabs } from "@openstatus/ui/components/ui/tabs";
import { cn } from "@openstatus/ui/lib/utils";

/*
 * Plan comparison table with a sticky plan header. Inside a dialog
 * (`in-data-[slot=dialog-content]`) the first column and the tabs take the
 * dialog's gutter, and the plan descriptions are dropped.
 */

export function PricingTableRoot({
  fill,
  className,
  ...props
}: React.ComponentProps<"div"> & {
  /** Take the remaining height of a flex column and scroll inside it. */
  fill?: boolean;
}) {
  return (
    <div
      data-slot="pricing-table-root"
      className={cn(
        "flex min-w-0 flex-col gap-4",
        fill && "min-h-0 flex-1",
        className,
      )}
      {...props}
    />
  );
}

export function PricingTableTabs({
  className,
  ...props
}: React.ComponentProps<typeof Tabs>) {
  return (
    <Tabs
      className={cn("in-data-[slot=dialog-content]:px-6", className)}
      {...props}
    />
  );
}

export function PricingTableTabBadge({
  className,
  ...props
}: React.ComponentProps<typeof Badge>) {
  return <Badge className={cn("ml-1.5 text-[10px]", className)} {...props} />;
}

// Not `Table`: its own overflow wrapper would trap the sticky header.
// `isolate`: keeps the header's z-10 from painting over the app nav.
export function PricingTable({
  className,
  ...props
}: React.ComponentProps<"table">) {
  return (
    <div
      data-slot="table-container"
      className="relative isolate min-h-0 w-full flex-1 overflow-auto in-data-[slot=dialog-content]:border-t"
    >
      <table
        data-slot="table"
        className={cn("w-full caption-bottom text-sm", className)}
        {...props}
      />
    </div>
  );
}

export function PricingTableCaption({
  className,
  ...props
}: React.ComponentProps<typeof TableCaption>) {
  return (
    <TableCaption
      className={cn("in-data-[slot=dialog-content]:pb-4", className)}
      {...props}
    />
  );
}

export function PricingTableHeader({
  className,
  ...props
}: React.ComponentProps<typeof TableHeader>) {
  return (
    <TableHeader
      className={cn(
        "bg-background sticky top-0 z-10 [&_td]:shadow-[inset_0_-1px_0_var(--color-border)] [&_th]:shadow-[inset_0_-1px_0_var(--color-border)] [&_tr]:border-0",
        className,
      )}
      {...props}
    />
  );
}

export function PricingTableHeaderRow({
  className,
  ...props
}: React.ComponentProps<typeof TableRow>) {
  return (
    <TableRow className={cn("hover:bg-transparent", className)} {...props} />
  );
}

/** The header cell above the feature column. */
export function PricingTableFeatureHead({
  className,
  ...props
}: React.ComponentProps<typeof TableHead>) {
  return (
    <TableHead
      className={cn(
        "min-w-40 p-2 align-bottom in-data-[slot=dialog-content]:pl-6",
        className,
      )}
      {...props}
    />
  );
}

/** A plan's header cell: summary on top, price and action at the bottom. */
export function PricingTablePlanHead({
  recommended,
  className,
  children,
  ...props
}: React.ComponentProps<typeof TableHead> & { recommended?: boolean }) {
  return (
    <TableHead
      className={cn(
        "text-foreground h-auto min-w-40 p-2 align-bottom",
        recommended && "bg-muted/30",
        className,
      )}
      {...props}
    >
      <div className="flex h-full flex-col justify-between gap-1">
        {children}
      </div>
    </TableHead>
  );
}

export function PricingTablePlanSummary({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="pricing-table-plan-summary"
      className={cn("flex flex-1 flex-col gap-1", className)}
      {...props}
    />
  );
}

/** A line under the plan title; `description` is muted and hidden in a dialog. */
export function PricingTablePlanNote({
  variant = "description",
  className,
  ...props
}: React.ComponentProps<"p"> & { variant?: "description" | "offer" }) {
  return (
    <p
      data-slot="pricing-table-plan-note"
      className={cn(
        "text-xs font-normal text-wrap",
        variant === "description" &&
          "text-muted-foreground in-data-[slot=dialog-content]:hidden",
        className,
      )}
      {...props}
    />
  );
}

/** The limit row pinned under the plan header. */
export function PricingTablePinnedRow({
  className,
  ...props
}: React.ComponentProps<typeof TableRow>) {
  return (
    <TableRow
      data-slot="pinned-row"
      className={cn("bg-info/10 hover:bg-info/10 font-medium", className)}
      {...props}
    />
  );
}

/** A full-width row holding a `PricingTableGroupTrigger`. */
export function PricingTableGroupRow({
  colSpan,
  children,
  ...props
}: React.ComponentProps<typeof TableRow> & { colSpan: number }) {
  return (
    <TableRow className="bg-muted/50" {...props}>
      <TableCell colSpan={colSpan} className="p-0">
        {children}
      </TableCell>
    </TableRow>
  );
}

export function PricingTableGroupTrigger({
  className,
  children,
  ...props
}: React.ComponentProps<"button">) {
  return (
    <button
      type="button"
      data-slot="pricing-table-group-trigger"
      className={cn(
        "group flex w-full items-center gap-2 p-2 text-left font-medium in-data-[slot=dialog-content]:pl-6",
        className,
      )}
      {...props}
    >
      <ChevronRight className="text-muted-foreground size-3.5 transition-transform duration-150 ease-out group-aria-expanded:rotate-90 motion-reduce:transition-none" />
      {children}
    </button>
  );
}

export function PricingTableFeatureCell({
  className,
  children,
  ...props
}: React.ComponentProps<typeof TableCell>) {
  return (
    <TableCell
      className={cn("in-data-[slot=dialog-content]:pl-6", className)}
      {...props}
    >
      <div className="flex items-center gap-2 text-wrap">{children}</div>
    </TableCell>
  );
}

export function PricingTableValueCell({
  recommended,
  className,
  ...props
}: React.ComponentProps<typeof TableCell> & { recommended?: boolean }) {
  return (
    <TableCell
      className={cn("font-mono", recommended && "bg-muted/30", className)}
      {...props}
    />
  );
}

/** The dash of a feature a plan does not include. */
export function PricingTableValueNone({
  className,
  ...props
}: React.ComponentProps<"span">) {
  return (
    <span
      data-slot="pricing-table-value-none"
      className={cn("text-muted-foreground/50", className)}
      {...props}
    >
      &#8208;
    </span>
  );
}
