import { cn } from "@openstatus/ui/lib/utils";

/** A line of controls above a section's content: a sentence on the left. A legend goes in the content's footer strip instead. */
export function SectionToolbar({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="section-toolbar"
      className={cn(
        "flex flex-wrap items-center justify-between gap-x-4 gap-y-2",
        className,
      )}
      {...props}
    />
  );
}
