import { ChevronDown } from "@openstatus/icons";
import { cn } from "@openstatus/ui/lib/utils";

/** Trailing chevron of a button that opens a menu. */
export function MenuChevron({ className }: { className?: string }) {
  return <ChevronDown className={cn("size-3.5 opacity-70", className)} />;
}
