import { Badge } from "@openstatus/ui/components/ui/badge";
import { cn } from "@openstatus/ui/lib/utils";

/** Overlapping tag badges; a hovered one slides clear of its neighbour. */
export function TableCellTags({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="table-cell-tags"
      className={cn("group/badges flex flex-wrap -space-x-2", className)}
      {...props}
    />
  );
}

export function TableCellTag({
  color,
  children,
}: {
  color: string;
  children: React.ReactNode;
}) {
  return (
    <Badge
      variant="outline"
      className="bg-background relative flex translate-x-0 items-center gap-1.5 rounded-full transition-transform hover:z-10 hover:translate-x-1"
    >
      <div
        className="size-2.5 rounded-full"
        style={{ backgroundColor: color }}
      />
      <span>{children}</span>
    </Badge>
  );
}
