"use client";

import { cn } from "@openstatus/ui/lib/utils";
import { type VariantProps, cva } from "class-variance-authority";
import { Command as CommandPrimitive } from "cmdk";

import { searchFieldClassName } from "@/components/common/list/search";

const searchFieldVariants = cva(searchFieldClassName, {
  variants: {
    variant: {
      // a control in a horizontal bar: the chips' height, and the one focus ring
      bar: "focus-visible:ring-ring/50 h-7 w-37.5 transition-shadow focus-visible:ring-3 lg:w-62.5 pointer-coarse:h-11",
      // the popover's header: edge to edge with a line under it, so it never
      // reads as a second selected row; `px-3` puts its text on the rows' edge
      list: "h-9 shrink-0 rounded-none border-b px-3",
    },
  },
  defaultVariants: { variant: "bar" },
});

/**
 * The search of a table's filter bar (`bar`) and of an `InlineCommandContent`
 * list (`list`). `list` filters the `Command` it sits in, so it only works there.
 */
export function SearchField({
  className,
  variant = "bar",
  onValueChange,
  ...props
}: Omit<React.ComponentProps<"input">, "value" | "onChange" | "type"> &
  VariantProps<typeof searchFieldVariants> & {
    value?: string;
    onValueChange?: (value: string) => void;
  }) {
  const shared = {
    "data-slot": "search-field",
    "data-variant": variant,
    className: cn(searchFieldVariants({ variant }), className),
    ...props,
  };
  if (variant === "list") {
    return <CommandPrimitive.Input onValueChange={onValueChange} {...shared} />;
  }
  return (
    <input
      type="text"
      onChange={(event) => onValueChange?.(event.target.value)}
      {...shared}
    />
  );
}
