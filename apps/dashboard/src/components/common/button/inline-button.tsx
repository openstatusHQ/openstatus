import { Button } from "@openstatus/ui/components/ui/button";
import { cn } from "@openstatus/ui/lib/utils";

/** A link-styled button inside a sentence, at the sentence's type size. */
export function InlineButton({
  className,
  ...props
}: React.ComponentProps<typeof Button>) {
  return (
    <Button
      variant="link"
      className={cn("h-auto p-0 text-[length:inherit]", className)}
      {...props}
    />
  );
}
