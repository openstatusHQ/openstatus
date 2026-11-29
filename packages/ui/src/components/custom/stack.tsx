import { cn } from "@openstatus/ui/lib/utils";

import {
  type Breakpoint,
  type ElementProps,
  GAP,
  type Gap,
  type PlacementProps,
  type Responsive,
  placement,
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

const ALIGN = {
  start: "items-start",
  center: "items-center",
  end: "items-end",
  baseline: "items-baseline",
  stretch: "items-stretch",
} as const;

const JUSTIFY = {
  start: "justify-start",
  center: "justify-center",
  end: "justify-end",
  between: "justify-between",
} as const;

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
  PlacementProps & {
    as?: StackElement;
    direction?: Responsive<Direction>;
    gap?: Gap;
    align?: keyof typeof ALIGN;
    justify?: keyof typeof JUSTIFY;
    wrap?: boolean;
    inline?: boolean;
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
      data-slot="stack"
      className={cn(
        inline ? "inline-flex" : "flex",
        responsive(direction, DIRECTION),
        gap && GAP[gap],
        align && ALIGN[align],
        justify && JUSTIFY[justify],
        wrap && "flex-wrap",
        placement({ grow, shrink, fill, push }),
      )}
      {...props}
    />
  );
}
