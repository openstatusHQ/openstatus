import { Button } from "@openstatus/ui/components/ui/button";
import { cn } from "@openstatus/ui/lib/utils";

/** A primary action that opens the paywall instead once the plan's limit is used up. */
export function ButtonLimited({
  limited,
  className,
  ...props
}: React.ComponentProps<typeof Button> & { limited: boolean }) {
  return (
    <Button
      data-limited={limited}
      className={cn("data-[limited=true]:opacity-80", className)}
      {...props}
    />
  );
}
