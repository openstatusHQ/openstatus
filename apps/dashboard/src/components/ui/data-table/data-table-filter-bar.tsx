import { Close } from "@openstatus/icons";
import { Button } from "@openstatus/ui/components/ui/button";
import { Input } from "@openstatus/ui/components/ui/input";
import { cn } from "@openstatus/ui/lib/utils";

/** The row of filters above a table; wraps on a narrow screen. */
export function DataTableFilterBar({
  className,
  children,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="data-table-filter-bar"
      className={cn("flex items-center justify-between", className)}
      {...props}
    >
      <div className="flex flex-1 flex-wrap items-center gap-2">{children}</div>
    </div>
  );
}

export function DataTableFilterInput({
  className,
  ...props
}: React.ComponentProps<typeof Input>) {
  return (
    <Input
      className={cn("h-8 w-[150px] shadow-none lg:w-[250px]", className)}
      {...props}
    />
  );
}

export function DataTableFilterReset({
  className,
  ...props
}: Omit<React.ComponentProps<typeof Button>, "variant" | "children">) {
  return (
    <Button
      variant="ghost"
      className={cn("h-8 px-2 lg:px-3", className)}
      {...props}
    >
      Reset
      <Close />
    </Button>
  );
}
