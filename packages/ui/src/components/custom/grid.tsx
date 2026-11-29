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

type Cols = "1" | "2" | "3" | "4" | "5" | "6" | "12";
type Span = "1" | "2" | "3" | "4" | "5" | "6" | "full";

const COLS: Record<Breakpoint, Record<Cols, string>> = {
  base: {
    "1": "grid-cols-1",
    "2": "grid-cols-2",
    "3": "grid-cols-3",
    "4": "grid-cols-4",
    "5": "grid-cols-5",
    "6": "grid-cols-6",
    "12": "grid-cols-12",
  },
  sm: {
    "1": "sm:grid-cols-1",
    "2": "sm:grid-cols-2",
    "3": "sm:grid-cols-3",
    "4": "sm:grid-cols-4",
    "5": "sm:grid-cols-5",
    "6": "sm:grid-cols-6",
    "12": "sm:grid-cols-12",
  },
  md: {
    "1": "md:grid-cols-1",
    "2": "md:grid-cols-2",
    "3": "md:grid-cols-3",
    "4": "md:grid-cols-4",
    "5": "md:grid-cols-5",
    "6": "md:grid-cols-6",
    "12": "md:grid-cols-12",
  },
  lg: {
    "1": "lg:grid-cols-1",
    "2": "lg:grid-cols-2",
    "3": "lg:grid-cols-3",
    "4": "lg:grid-cols-4",
    "5": "lg:grid-cols-5",
    "6": "lg:grid-cols-6",
    "12": "lg:grid-cols-12",
  },
  xl: {
    "1": "xl:grid-cols-1",
    "2": "xl:grid-cols-2",
    "3": "xl:grid-cols-3",
    "4": "xl:grid-cols-4",
    "5": "xl:grid-cols-5",
    "6": "xl:grid-cols-6",
    "12": "xl:grid-cols-12",
  },
};

const SPAN: Record<Breakpoint, Record<Span, string>> = {
  base: {
    "1": "col-span-1",
    "2": "col-span-2",
    "3": "col-span-3",
    "4": "col-span-4",
    "5": "col-span-5",
    "6": "col-span-6",
    full: "col-span-full",
  },
  sm: {
    "1": "sm:col-span-1",
    "2": "sm:col-span-2",
    "3": "sm:col-span-3",
    "4": "sm:col-span-4",
    "5": "sm:col-span-5",
    "6": "sm:col-span-6",
    full: "sm:col-span-full",
  },
  md: {
    "1": "md:col-span-1",
    "2": "md:col-span-2",
    "3": "md:col-span-3",
    "4": "md:col-span-4",
    "5": "md:col-span-5",
    "6": "md:col-span-6",
    full: "md:col-span-full",
  },
  lg: {
    "1": "lg:col-span-1",
    "2": "lg:col-span-2",
    "3": "lg:col-span-3",
    "4": "lg:col-span-4",
    "5": "lg:col-span-5",
    "6": "lg:col-span-6",
    full: "lg:col-span-full",
  },
  xl: {
    "1": "xl:col-span-1",
    "2": "xl:col-span-2",
    "3": "xl:col-span-3",
    "4": "xl:col-span-4",
    "5": "xl:col-span-5",
    "6": "xl:col-span-6",
    full: "xl:col-span-full",
  },
};

const gridVariants = cva("grid", {
  variants: {
    gap: GAP,
    align: {
      start: "items-start",
      center: "items-center",
      end: "items-end",
    },
    ...PLACEMENT,
  },
});

export type GridProps = ElementProps &
  VariantProps<typeof gridVariants> & {
    as?: "div" | "ul" | "ol" | "section" | "dl";
    cols?: Responsive<Cols>;
  };

export function Grid({
  as: Tag = "div",
  cols,
  gap,
  align,
  grow,
  shrink,
  fill,
  push,
  ...props
}: GridProps) {
  return (
    <Tag
      {...props}
      data-slot="grid"
      className={cn(
        gridVariants({ gap, align, grow, shrink, fill, push }),
        responsive(cols, COLS),
      )}
    />
  );
}

export type GridItemProps = ElementProps & {
  as?: "div" | "li";
  span?: Responsive<Span>;
};

export function GridItem({ as: Tag = "div", span, ...props }: GridItemProps) {
  return (
    <Tag
      data-slot="grid-item"
      className={cn("min-w-0", responsive(span, SPAN))}
      {...props}
    />
  );
}
