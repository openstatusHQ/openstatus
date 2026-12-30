import { cn } from "@openstatus/ui/lib/utils";
import { type VariantProps, cva } from "class-variance-authority";

const statusDotVariants = cva("inline-block shrink-0", {
  variants: {
    shape: {
      round: "rounded-full",
      square: "rounded-xs",
    },
    size: {
      default: "size-2",
      sm: "size-1.5",
    },
    variant: {
      default: "bg-muted-foreground",
      success: "bg-success",
      warning: "bg-warning",
      destructive: "bg-destructive",
      info: "bg-info",
    },
  },
  defaultVariants: {
    variant: "default",
    shape: "round",
    size: "default",
  },
});

export type StatusVariant = NonNullable<
  VariantProps<typeof statusDotVariants>["variant"]
>;

export function StatusDot({
  className,
  variant,
  shape,
  size,
  ...props
}: React.ComponentProps<"span"> & VariantProps<typeof statusDotVariants>) {
  return (
    <span
      data-slot="status-dot"
      aria-hidden="true"
      className={cn(statusDotVariants({ variant, shape, size }), className)}
      {...props}
    />
  );
}
