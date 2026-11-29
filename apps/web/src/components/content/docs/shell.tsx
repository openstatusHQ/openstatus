import { type VariantProps, cva } from "class-variance-authority";

import { cn } from "@/lib/utils";

const railVariants = cva("hidden w-56 shrink-0", {
  variants: { from: { lg: "lg:block", xl: "xl:block" } },
});

/** A side rail of the docs layout, hidden below `from`. */
export function DocsRail({
  className,
  from,
  children,
  ...props
}: React.ComponentProps<"aside"> & {
  from: NonNullable<VariantProps<typeof railVariants>["from"]>;
}) {
  return (
    <aside
      data-slot="docs-rail"
      className={cn(railVariants({ from }), className)}
      {...props}
    >
      {children}
    </aside>
  );
}

export function DocsRailSticky({
  className,
  stacked,
  ...props
}: React.ComponentProps<"div"> & {
  /** Space out several blocks in the rail. */
  stacked?: boolean;
}) {
  return (
    <div
      data-slot="docs-rail-sticky"
      className={cn(
        "sticky top-4 max-h-[calc(100vh-2rem)] overflow-y-auto",
        stacked && "space-y-2",
        className,
      )}
      {...props}
    />
  );
}

/** Holds what only the small-screen docs layout shows. */
export function DocsMobileOnly({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="docs-mobile-only"
      className={cn("lg:hidden", className)}
      {...props}
    />
  );
}
