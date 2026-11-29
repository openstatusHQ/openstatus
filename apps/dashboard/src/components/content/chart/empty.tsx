import { EmptyStateContainer } from "@/components/content/layout/empty-state";
import { cn } from "@/lib/utils";

const HEIGHT = {
  default: "h-[250px]",
  sm: "h-[130px]",
} as const;

/** Fills a chart's slot at the chart's height so a resolving fetch never shifts the page. */
export function ChartEmpty({
  className,
  children,
  height = "default",
  ...props
}: React.ComponentProps<typeof EmptyStateContainer> & {
  height?: keyof typeof HEIGHT;
}) {
  return (
    <EmptyStateContainer
      data-slot="chart-empty"
      className={cn(HEIGHT[height], "py-2", className)}
      {...props}
    >
      {children}
    </EmptyStateContainer>
  );
}
