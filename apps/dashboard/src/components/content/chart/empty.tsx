import { Skeleton } from "@openstatus/ui/components/ui/skeleton";
import { type VariantProps, cva } from "class-variance-authority";

import { EmptyStateContainer } from "@/components/content/layout/empty-state";
import { cn } from "@/lib/utils";

const chartSlotVariants = cva("w-full", {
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
  VariantProps<typeof chartSlotVariants>) {
  return (
    <EmptyStateContainer
      data-slot="chart-empty"
      className={cn(
        chartSlotVariants({ height }),
        // the chart card is the frame
        "py-2 in-data-[slot=chart-card]:border-0",
        className,
      )}
      {...props}
    >
      {children}
    </EmptyStateContainer>
  );
}

/** Holds a chart's slot while its data loads. */
export function ChartSkeleton({
  className,
  height,
  ...props
}: React.ComponentProps<typeof Skeleton> &
  VariantProps<typeof chartSlotVariants>) {
  return (
    <Skeleton
      data-slot="chart-skeleton"
      className={cn(chartSlotVariants({ height }), className)}
      {...props}
    />
  );
}
