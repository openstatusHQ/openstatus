import { Button } from "@openstatus/ui/components/ui/button";
import { cn } from "@openstatus/ui/lib/utils";

/** An outline button short enough to keep the row height. */
export function TableCellButton({
  className,
  ...props
}: Omit<React.ComponentProps<typeof Button>, "variant" | "size">) {
  return (
    <Button
      variant="outline"
      size="sm"
      className={cn("h-7", className)}
      {...props}
    />
  );
}
