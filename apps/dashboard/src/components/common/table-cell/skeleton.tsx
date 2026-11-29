import { Skeleton } from "@openstatus/ui/components/ui/skeleton";
import { cn } from "@openstatus/ui/lib/utils";

export function TableCellSkeleton({
  className,
  size,
  width,
  ...props
}: React.ComponentProps<typeof Skeleton> & {
  size?: "sm";
  width?: "full";
}) {
  return (
    <Skeleton
      className={cn(
        "h-5 w-12",
        size === "sm" && "h-4",
        width === "full" && "w-full",
        className,
      )}
      {...props}
    />
  );
}
