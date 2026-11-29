import { cn } from "@/lib/utils";

export type ToolTone =
  | "muted"
  | "faint"
  | "success"
  | "success-soft"
  | "info"
  | "warning"
  | "destructive";

const FILL = {
  muted: "bg-muted-foreground",
  faint: "bg-muted-foreground/30",
  success: "bg-success",
  "success-soft": "bg-success/80",
  info: "bg-info",
  warning: "bg-warning",
  destructive: "bg-destructive",
} as const satisfies Record<ToolTone, string>;

/** The status square of a result row, centred in its icon column. */
export function ToolStatusSquare({
  tone,
  className,
  ...props
}: React.ComponentProps<"div"> & { tone: ToolTone }) {
  return (
    <div
      data-slot="tool-status-square"
      className={cn("mx-auto size-4", FILL[tone], className)}
      {...props}
    />
  );
}

/** One entry of the colour legend above a result table. */
export function ToolLegendChip({
  tone,
  className,
  ...props
}: React.ComponentProps<"div"> & { tone: ToolTone }) {
  return (
    <div
      data-slot="tool-legend-chip"
      className={cn("text-background text-base", FILL[tone], className)}
      {...props}
    />
  );
}
