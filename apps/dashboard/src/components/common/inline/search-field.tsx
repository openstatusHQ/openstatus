"use client";

import { Input } from "@openstatus/ui/components/ui/input";
import { cn } from "@openstatus/ui/lib/utils";
import { type VariantProps, cva } from "class-variance-authority";
import { Command as CommandPrimitive } from "cmdk";

import { searchFieldClassName } from "@/components/common/list/search";

const searchFieldVariants = cva("", {
  variants: {
    variant: {
      // bordered, so it stands apart from the borderless filter chips, with
      // the edge of the table under it: `border-border`, not `--input`, and
      // `bg-clip-padding` so the dark fill does not brighten that edge
      bar: "border-border h-8 w-37.5 bg-clip-padding shadow-none lg:w-62.5 pointer-coarse:h-11",
      // the popover's header: a muted fill, edge to edge with a line under
      // it, so it never reads as a second selected row. Focused from the start,
      // so focus darkens that line: a ring would always be there
      list: cn(
        searchFieldClassName,
        "focus-visible:border-ring h-9 shrink-0 rounded-none border-b px-3",
      ),
      // `list` on top of a `CommandDialog`, whose rows are taller (48px, set
      // by the dialog): its close button sits over the field's right end, so
      // the text stops short of it
      dialog: cn(
        searchFieldClassName,
        "focus-visible:border-ring h-12 shrink-0 rounded-none border-b pr-10 pl-3",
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
  type = "text",
  ...props
}: Omit<React.ComponentProps<"input">, "value" | "onChange" | "type"> &
  VariantProps<typeof searchFieldVariants> & {
    value?: string;
    /** `bar` only: `search` for a field outside a filter bar, with the browser's clear control. */
    type?: "text" | "search";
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
      type={type}
      onChange={(event) => onValueChange?.(event.target.value)}
      {...shared}
    />
  );
}
