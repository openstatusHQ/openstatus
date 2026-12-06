import { DialogContent } from "@openstatus/ui/components/ui/dialog";
import { cn } from "@openstatus/ui/lib/utils";

/** A dialog one step narrower than the stock width, for a single field or a short message. */
export function DialogContentCompact({
  className,
  ...props
}: React.ComponentProps<typeof DialogContent>) {
  return <DialogContent className={cn("sm:max-w-md", className)} {...props} />;
}
