import { Check } from "@openstatus/icons";
import { Badge } from "@openstatus/ui/components/ui/badge";
import { cn } from "@openstatus/ui/lib/utils";

/** The number of a setup step, or a check once the step is done. */
export function StepBadge({
  done,
  index,
  className,
  ...props
}: Omit<React.ComponentProps<typeof Badge>, "children" | "variant"> & {
  done: boolean;
  index: number;
}) {
  return (
    <Badge
      variant={done ? "default" : "outline"}
      className={cn("size-6 p-0", className)}
      {...props}
    >
      {done ? <Check className="size-3" /> : index}
    </Badge>
  );
}
