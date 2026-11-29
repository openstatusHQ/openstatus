import { type VariantProps, cva } from "class-variance-authority";

import { EmptyStateContainer } from "@/components/content/layout/empty-state";
import { cn } from "@/lib/utils";

const chartEmptyVariants = cva("py-2", {
  variants: {
    height: {
      default: "h-[250px]",
      sm: "h-[130px]",
    },
  },
  defaultVariants: { height: "default" },
});

/** Fills a chart's slot at the chart's height so a resolving fetch never shifts the page. */
export function ChartEmpty({
  className,
  children,
  height,
  ...props
}: React.ComponentProps<typeof EmptyStateContainer> &
  VariantProps<typeof chartEmptyVariants>) {
  return (
    <EmptyStateContainer
      data-slot="chart-empty"
      className={cn(chartEmptyVariants({ height }), className)}
      {...props}
    >
      {children}
    </EmptyStateContainer>
  );
}
