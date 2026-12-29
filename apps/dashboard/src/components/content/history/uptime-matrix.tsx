import { Next } from "@openstatus/icons";
import {
  Table,
  TableCell,
  TableHead,
  TableRow,
} from "@openstatus/ui/components/ui/table";
import { Tabs } from "@openstatus/ui/components/ui/tabs";
import { cn } from "@openstatus/ui/lib/utils";

/** Mode tabs that scroll sideways instead of widening the card. */
export function UptimeMatrixTabs({
  className,
  ...props
}: React.ComponentProps<typeof Tabs>) {
  return <Tabs className={cn("overflow-x-auto", className)} {...props} />;
}

/** A bordered reference table: rows are cases, columns are what they count as. */
export function UptimeMatrix({
  className,
  children,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="uptime-matrix"
      className={cn("bg-card overflow-hidden rounded-lg border", className)}
      {...props}
    >
      <Table>{children}</Table>
    </div>
  );
}

// Reference rows are not actionable, so they do not light up on hover.
export function UptimeMatrixRow({
  className,
  ...props
}: React.ComponentProps<typeof TableRow>) {
  return (
    <TableRow className={cn("hover:bg-transparent", className)} {...props} />
  );
}

export function UptimeMatrixHead({
  value,
  className,
  ...props
}: React.ComponentProps<typeof TableHead> & {
  /** A value column: right-aligned, fixed width from `sm`. */
  value?: boolean;
}) {
  return (
    <TableHead
      className={cn(
        "text-foreground",
        value && "text-right sm:w-48",
        className,
      )}
      {...props}
    />
  );
}

export function UptimeMatrixCell({
  value,
  className,
  ...props
}: React.ComponentProps<typeof TableCell> & { value?: boolean }) {
  return (
    <TableCell
      className={cn(value ? "text-right" : "whitespace-normal", className)}
      {...props}
    />
  );
}

/** After a row label, from `sm`. */
export function UptimeMatrixHint({
  className,
  ...props
}: React.ComponentProps<"span">) {
  return (
    <span
      data-slot="uptime-matrix-hint"
      className={cn("text-muted-foreground hidden sm:inline", className)}
      {...props}
    />
  );
}

/** A value that differs from the configured mode: `before` struck through, then the children. */
export function UptimeMatrixChange({
  before,
  className,
  children,
  ...props
}: React.ComponentProps<"span"> & { before: React.ReactNode }) {
  return (
    <span
      data-slot="uptime-matrix-change"
      className={cn(
        "-mr-1.5 inline-flex items-center gap-1.5 rounded-md border px-1.5 py-0.5",
        className,
      )}
      {...props}
    >
      <s className="text-muted-foreground font-mono">{before}</s>
      <Next aria-label="becomes" className="text-muted-foreground size-3" />
      {children}
    </span>
  );
}
