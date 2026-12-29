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
 * The strip that closes a card under a line: a form's submit row, a chart's
 * or a heatmap's legend, a list's "show more". One definition, so they share
 * a fill and a height (52px) whatever they hold. See `docs/DESIGN.md`.
 */
export const cardStripClassName =
  "bg-card-strip flex min-h-13 items-center border-t px-3 py-2.5 sm:px-4";

/** Added to the strip inside a table: a row's height and a cell's side padding. */
export const tableStripClassName = "min-h-10 px-2 py-1.5 sm:px-2";
