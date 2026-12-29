import {
  Table,
  TableCell,
  TableHead,
  TableRow,
} from "@openstatus/ui/components/ui/table";
import { cn } from "@openstatus/ui/lib/utils";

import {
  cardStripClassName,
  tableStripClassName,
} from "@/components/common/card/card";

/**
 * Rows are components, columns are months: framed like `DataTable`, scrolling
 * sideways under a pinned name column. `footer` sits inside the frame, for the pagination.
 */
export function MonthTable({
  className,
  children,
  footer,
  ...props
}: React.ComponentProps<"div"> & { footer?: React.ReactNode }) {
  return (
    <div
      data-slot="month-table"
      className={cn("bg-card overflow-hidden rounded-lg border", className)}
      {...props}
    >
      <Table>{children}</Table>
      {footer}
    </div>
  );
}

/** A line of help in the strip that closes the table. */
export function MonthTableHint({
  className,
  ...props
}: React.ComponentProps<"p">) {
  return (
    <p
      data-slot="month-table-hint"
      className={cn(
        cardStripClassName,
        tableStripClassName,
        "text-muted-foreground text-sm",
        className,
      )}
      {...props}
    />
  );
}

// Cells are figures to read across, not actions, so rows do not light up on hover.
export function MonthTableRow({
  className,
  ...props
}: React.ComponentProps<typeof TableRow>) {
  return (
    <TableRow className={cn("hover:bg-transparent", className)} {...props} />
  );
}

const NAME = "bg-card sticky left-0 z-10 max-w-48 truncate";

export function MonthTableHead({
  name,
  selected,
  className,
  ...props
}: React.ComponentProps<typeof TableHead> & {
  /** The pinned first column; the others are right-aligned. */
  name?: boolean;
  /** The column of the month zoomed into. */
  selected?: boolean;
}) {
  return (
    <TableHead
      className={cn(
        // DataTable's header tint, painted per cell: the pinned one has to be opaque
        selected
          ? "bg-muted"
          : "bg-card from-muted/40 to-muted/40 bg-gradient-to-r",
        // a month button fills the cell, so the whole header is the target
        name
          ? "sticky left-0 z-10 max-w-48 truncate"
          : // one width for every month, so the name column takes the slack
            "w-28 min-w-24 text-right has-[button]:p-0",
        className,
      )}
      {...props}
    />
  );
}

/** A month header that zooms into the month; it fills its `MonthTableHead`. */
export function MonthTableMonth({
  className,
  ...props
}: React.ComponentProps<"button">) {
  return (
    <button
      type="button"
      data-slot="month-table-month"
      className={cn(
        "decoration-muted-foreground/50 focus-visible:ring-ring/50 flex h-10 w-full cursor-pointer items-center justify-end px-2 font-medium decoration-dashed underline-offset-2 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-inset",
        className,
      )}
      {...props}
    />
  );
}

const CELL_TONE = {
  foreground: "",
  muted: "text-muted-foreground",
  faint: "text-muted-foreground/50",
  destructive: "text-destructive",
  success: "text-success",
} as const;

export function MonthTableCell({
  name,
  selected,
  tone = "foreground",
  note,
  className,
  children,
  ...props
}: React.ComponentProps<typeof TableCell> & {
  name?: boolean;
  selected?: boolean;
  tone?: keyof typeof CELL_TONE;
  /** Read out after the value: what the tone says in color, in words. */
  note?: string;
}) {
  return (
    <TableCell
      className={cn(
        name ? NAME : "text-right font-mono tabular-nums",
        CELL_TONE[tone],
        selected && "bg-muted",
        className,
      )}
      {...props}
    >
      {children}
      {note ? <span className="sr-only">, {note}</span> : null}
    </TableCell>
  );
}
