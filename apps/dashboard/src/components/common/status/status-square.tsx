import { cn } from "@openstatus/ui/lib/utils";

const VARIANT: Record<string, string> = {
  success: "bg-success",
  degraded: "bg-warning",
  error: "bg-destructive",
};

/** The square marker of a check result; an unknown status is muted. */
export function StatusSquare({
  status,
  className,
  ...props
}: React.ComponentProps<"div"> & { status?: string | null }) {
  return (
    <div
      data-slot="status-square"
      className={cn(
        "h-2.5 w-2.5 rounded-xs",
        VARIANT[status ?? ""] ?? "bg-muted",
        className,
      )}
      {...props}
    />
  );
}
