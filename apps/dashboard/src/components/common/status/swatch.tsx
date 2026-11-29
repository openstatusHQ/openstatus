import { cn } from "@openstatus/ui/lib/utils";

const STATUS_SWATCH: Record<string, string> = {
  success: "bg-success",
  degraded: "bg-warning",
  error: "bg-destructive",
  fail: "bg-destructive",
};

export function hasStatusSwatch(value: string) {
  return value in STATUS_SWATCH;
}

/** The square a logs table draws for a result; nothing for an unknown value. */
export function StatusSwatch({
  value,
  className,
  ...props
}: React.ComponentProps<"div"> & { value: string }) {
  const swatch = STATUS_SWATCH[value];
  if (!swatch) return null;
  return (
    <div
      data-slot="status-swatch"
      className={cn(swatch, "size-2.5 shrink-0 rounded-[2px]", className)}
      {...props}
    />
  );
}
