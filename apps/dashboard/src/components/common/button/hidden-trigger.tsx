import { cn } from "@openstatus/ui/lib/utils";

/** A trigger only reachable in code, for a sheet or dialog opened from a menu item via its ref. */
export function HiddenTrigger({
  children,
  className,
  ...props
}: React.ComponentProps<"button">) {
  return (
    // `asChild` parents inject their own className; it must not replace `sr-only`.
    <button type="button" className={cn(className, "sr-only")} {...props}>
      {children}
    </button>
  );
}
