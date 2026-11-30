import { ChevronDown } from "@openstatus/icons";
import { Button } from "@openstatus/ui/components/ui/button";
import { cn } from "@openstatus/ui/lib/utils";

/** The narrow chevron half of a split button in a `ButtonGroup`; opens the other options. */
export function SplitButtonTrigger({
  className,
  ...props
}: Omit<React.ComponentProps<typeof Button>, "children">) {
  return (
    <Button
      variant="outline"
      size="sm"
      className={cn("pl-2!", className)}
      {...props}
    >
      <ChevronDown />
    </Button>
  );
}
