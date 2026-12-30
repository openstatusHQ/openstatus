import { TooltipContent } from "@openstatus/ui/components/ui/tooltip";
import { cn } from "@openstatus/ui/lib/utils";

/** Tooltip text followed by its keyboard shortcut on one line. */
export function TooltipContentShortcut({
  className,
  ...props
}: React.ComponentProps<typeof TooltipContent>) {
  return (
    <TooltipContent
      className={cn("flex items-center gap-2", className)}
      {...props}
    />
  );
}
