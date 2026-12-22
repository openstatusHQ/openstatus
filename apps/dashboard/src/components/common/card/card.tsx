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
