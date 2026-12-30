import { Kbd, KbdGroup } from "@openstatus/ui/components/ui/kbd";
import { TooltipContent } from "@openstatus/ui/components/ui/tooltip";
import { cn } from "@openstatus/ui/lib/utils";

/** Tooltip body with the keyboard shortcut after the label. */
export function TooltipContentShortcut({
  className,
  keys,
  children,
  ...props
}: React.ComponentProps<typeof TooltipContent> & { keys: string[] }) {
  return (
    <TooltipContent
      className={cn("flex items-center gap-2", className)}
      {...props}
    >
      {children}
      <KbdGroup>
        {keys.map((key) => (
          <Kbd key={key}>{key}</Kbd>
        ))}
      </KbdGroup>
    </TooltipContent>
  );
}
