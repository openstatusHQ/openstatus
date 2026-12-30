import { cn } from "@openstatus/ui/lib/utils";

/** The square marker of a check result; an unknown status is muted. */
export function StatusSquare({
  status,
  className,
  ...props
}: React.ComponentProps<"div"> & { status?: string | null }) {
  return (
    <div
      data-slot="status-square"
      data-status={status ?? undefined}
      className={cn(
        "bg-muted size-2.5 rounded-xs",
        "data-[status=success]:bg-success data-[status=degraded]:bg-warning data-[status=error]:bg-destructive",
        className,
      )}
      {...props}
    />
  );
}
