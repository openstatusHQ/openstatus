import type { DialogContent } from "@openstatus/ui/components/ui/dialog";
import { cn } from "@openstatus/ui/lib/utils";

import { DialogContentScroll } from "@/components/content/form/fields";

// defined next to the form parts, which were its first users
export { DialogContentScroll };

/**
 * A dialog one step narrower than the stock width, for a single field or a
 * short message. Scrolls like `DialogContentScroll`.
 */
export function DialogContentCompact({
  className,
  ...props
}: React.ComponentProps<typeof DialogContent>) {
  return (
    <DialogContentScroll className={cn("sm:max-w-md", className)} {...props} />
  );
}
