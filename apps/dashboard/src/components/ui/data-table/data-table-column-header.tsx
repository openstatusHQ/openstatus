import { ChevronDown, ChevronUp } from "@openstatus/icons";
import { Button } from "@openstatus/ui/components/ui/button";
import { cn } from "@openstatus/ui/lib/utils";
import type { Column } from "@tanstack/react-table";

interface DataTableColumnHeaderProps<
  TData,
  TValue,
> extends React.ComponentProps<"button"> {
  column: Column<TData, TValue>;
  title: string;
  align?: "end";
}

export function DataTableColumnHeader<TData, TValue>({
  column,
  title,
  align,
  className: classNameProp,
  ...props
}: DataTableColumnHeaderProps<TData, TValue>) {
  const className = cn(align === "end" && "justify-end", classNameProp);
  if (!column.getCanSort()) {
    return <div className={cn(className)}>{title}</div>;
  }

  return (
    <Button
      variant="ghost"
      size="sm"
      onClick={() => {
        column.toggleSorting(undefined);
      }}
      className={cn(
        "flex h-7 w-full items-center justify-between gap-2 px-0 py-0 hover:bg-transparent dark:hover:bg-transparent",
        className,
      )}
      {...props}
    >
      <span>{title}</span>
      <span className="flex flex-col">
        <ChevronUp
          className={cn(
            "-mb-0.5 size-3",
            column.getIsSorted() === "asc"
              ? "text-accent-foreground"
              : "text-muted-foreground",
          )}
        />
        <ChevronDown
          className={cn(
            "-mt-0.5 size-3",
            column.getIsSorted() === "desc"
              ? "text-accent-foreground"
              : "text-muted-foreground",
          )}
        />
      </span>
    </Button>
  );
}
