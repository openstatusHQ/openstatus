import { Close } from "@openstatus/icons";
import { Button } from "@openstatus/ui/components/ui/button";
import { cn } from "@openstatus/ui/lib/utils";

import { InlineControlGroup } from "@/components/common/inline/control";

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
      <InlineControlGroup className="flex-1">{children}</InlineControlGroup>
    </div>
  );
}

export function DataTableFilterReset({
  className,
  ...props
}: Omit<React.ComponentProps<typeof Button>, "variant" | "children">) {
  return (
    <Button
      variant="ghost"
      className={cn(
        "text-muted-foreground h-7 px-1.5 font-normal pointer-coarse:h-11",
        className,
      )}
      {...props}
    >
      Reset
      <Close />
    </Button>
  );
}
