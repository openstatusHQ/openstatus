import { cn } from "@openstatus/ui/lib/utils";

/** The label of a checkbox filter option that leads with a marker. */
export function FilterOptionLabel({
  className,
  ...props
}: React.ComponentProps<"span">) {
  return (
    <span
      data-slot="filter-option-label"
      className={cn("flex items-center gap-2 truncate font-normal", className)}
      {...props}
    />
  );
}
