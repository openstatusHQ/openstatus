import { cn } from "@openstatus/ui/lib/utils";
import { type VariantProps, cva } from "class-variance-authority";

import {
  type Breakpoint,
  type ElementProps,
  GAP,
  PLACEMENT,
  type Responsive,
  responsive,
} from "./layout";

type Direction = "row" | "column";

const DIRECTION: Record<Breakpoint, Record<Direction, string>> = {
  base: { row: "flex-row", column: "flex-col" },
  sm: { row: "sm:flex-row", column: "sm:flex-col" },
  md: { row: "md:flex-row", column: "md:flex-col" },
  lg: { row: "lg:flex-row", column: "lg:flex-col" },
  xl: { row: "xl:flex-row", column: "xl:flex-col" },
};

const stackVariants = cva("", {
  variants: {
    inline: { true: "inline-flex", false: "flex" },
    gap: GAP,
    align: {
      start: "items-start",
      center: "items-center",
      end: "items-end",
      baseline: "items-baseline",
      stretch: "items-stretch",
    },
    justify: {
      start: "justify-start",
      center: "justify-center",
      end: "justify-end",
      between: "justify-between",
    },
    wrap: { true: "flex-wrap" },
    ...PLACEMENT,
  },
  defaultVariants: { inline: false },
});

type StackElement =
  | "div"
  | "span"
  | "ul"
  | "ol"
  | "li"
  | "section"
  | "main"
  | "nav"
  | "header"
  | "footer"
  | "aside"
  | "article";

export type StackProps = ElementProps &
  VariantProps<typeof stackVariants> & {
    as?: StackElement;
    direction?: Responsive<Direction>;
  };

/** A flex container. Column by default; `direction="row"` for a line of items. */
export function Stack({
  as: Tag = "div",
  direction = "column",
  gap,
  align,
  justify,
  wrap,
  inline,
  grow,
  shrink,
  fill,
  push,
  ...props
}: StackProps) {
  return (
    <Tag
      {...props}
      data-slot="stack"
      className={cn(
        stackVariants({
          inline,
          gap,
          align,
          justify,
          wrap,
          grow,
          shrink,
          fill,
          push,
        }),
        responsive(direction, DIRECTION),
      )}
    />
  );
}
