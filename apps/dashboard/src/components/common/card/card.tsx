import { Card as StockCard } from "@openstatus/ui/components/ui/card";
import { cn } from "@openstatus/ui/lib/utils";

/** The stock card as a container inside the page's card: 10px, flat. */
export function Card({
  className,
  ...props
}: React.ComponentProps<typeof StockCard>) {
  return (
    <StockCard className={cn("rounded-lg shadow-none", className)} {...props} />
  );
}

/**
 * The strip that closes a card under a line, such as a form's submit row: a
 * faint fill (`bg-muted/50`, as elsewhere in the kit), 52px tall whatever it holds.
 */
export const cardStripClassName =
  "bg-muted/50 flex min-h-13 items-center border-t px-3 py-2.5 sm:px-4";
