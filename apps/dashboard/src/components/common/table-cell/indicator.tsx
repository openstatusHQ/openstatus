import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@openstatus/ui/components/ui/tooltip";
import { type VariantProps, cva } from "class-variance-authority";

import { cn } from "@/lib/utils";

const indicatorVariants = cva("size-2.5 rounded-full", {
  variants: {
    variant: {
      success: "bg-success",
      warning: "bg-warning",
      destructive: "bg-destructive",
      info: "bg-info",
      muted: "bg-muted-foreground",
    },
  },
  defaultVariants: { variant: "muted" },
});

export function TableCellIndicator({
  variant,
  label,
  className,
  ...props
}: React.ComponentProps<"div"> &
  VariantProps<typeof indicatorVariants> & { label: string }) {
  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger asChild>
          <div
            data-slot="table-cell-indicator"
            data-variant={variant ?? "muted"}
            className={cn("flex items-center justify-center", className)}
            {...props}
          >
            <div
              className={indicatorVariants({ variant })}
              aria-label={label}
            />
          </div>
        </TooltipTrigger>
        <TooltipContent className="font-mono">{label}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}
