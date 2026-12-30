import { Button } from "@openstatus/ui/components/ui/button";
import { cn } from "@openstatus/ui/lib/utils";

/** Compact ghost button holding one icon; `label` is read by screen readers. */
export function IconButton({
  className,
  label,
  children,
  ...props
}: React.ComponentProps<typeof Button> & { label: string }) {
  return (
    <Button
      variant="ghost"
      size="icon"
      className={cn("size-7", className)}
      {...props}
    >
      {children}
      <span className="sr-only">{label}</span>
    </Button>
  );
}
