"use client";

import { Input } from "@openstatus/ui/components/ui/input";
import { cn } from "@openstatus/ui/lib/utils";
import { type VariantProps, cva } from "class-variance-authority";
import { Command as CommandPrimitive } from "cmdk";

import { searchFieldClassName } from "@/components/common/list/search";

const searchFieldVariants = cva("", {
  variants: {
    variant: {
      // a control in a horizontal bar: the stock bordered input, so it reads
      // as the one place to type next to the borderless filter chips
      // `border-border`: it sits on a table, so it takes the table's edge and
      // not the lighter `--input` one that dark mode gives form fields;
      // `bg-clip-padding` keeps its dark fill from brightening that edge
      bar: "border-border h-8 w-37.5 bg-clip-padding shadow-none lg:w-62.5 pointer-coarse:h-11",
      // the popover's header: a muted fill, edge to edge with a line under
      // it, so it never reads as a second selected row; `px-3` puts its text
      // on the rows' edge
      list: cn(searchFieldClassName, "h-9 shrink-0 rounded-none border-b px-3"),
      // `list` on top of a `CommandDialog`, whose rows are taller (48px, set
      // by the dialog): its close button sits over the field's right end, so
      // the text stops short of it
      dialog: cn(
        searchFieldClassName,
        "h-12 shrink-0 rounded-none border-b pr-10 pl-3",
      ),
    },
  },
  defaultVariants: { variant: "bar" },
});

/**
 * The search of a table's filter bar (`bar`) and of an `InlineCommandContent`
 * list (`list`, or `dialog` in a `CommandDialog`). Those two filter the
 * `Command` they sit in, so they only work there.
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
  if (variant === "list" || variant === "dialog") {
    return <CommandPrimitive.Input onValueChange={onValueChange} {...shared} />;
  }
  return (
    <Input
      type="text"
      onChange={(event) => onValueChange?.(event.target.value)}
      {...shared}
    />
  );
}
