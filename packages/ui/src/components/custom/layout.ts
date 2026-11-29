import type * as React from "react";

/** A value, or one per breakpoint. Tailwind needs static names, so every pair is spelled out below. */
export type Responsive<T extends string> = T | Partial<Record<Breakpoint, T>>;

export type Breakpoint = "base" | "sm" | "md" | "lg" | "xl";

export type Gap = keyof typeof GAP;

/** How a primitive sits in its parent flex or grid. */
export type PlacementProps = {
  /** Take the remaining space and allow shrinking below the content width. */
  grow?: boolean;
  /** Keep the intrinsic width in a row that would squeeze it. */
  shrink?: false;
  /** Span the parent's full width. */
  fill?: boolean;
  /** Push to the far end of a row. */
  push?: boolean;
};

/** Shared HTML attributes without the styling escape hatches. */
export type ElementProps = Omit<
  React.HTMLAttributes<HTMLElement>,
  "className" | "style"
>;

export const GAP = {
  "0": "gap-0",
  px: "gap-px",
  "0.5": "gap-0.5",
  "1": "gap-1",
  "1.5": "gap-1.5",
  "2": "gap-2",
  "3": "gap-3",
  "4": "gap-4",
  "5": "gap-5",
  "6": "gap-6",
  "8": "gap-8",
  "10": "gap-10",
  "12": "gap-12",
} as const;

export function placement({ grow, shrink, fill, push }: PlacementProps) {
  return [
    grow && "min-w-0 flex-1",
    shrink === false && "shrink-0",
    fill && "w-full",
    push && "ml-auto",
  ];
}

/** Looks a responsive value up in a `{ breakpoint: { value: class } }` table. */
export function responsive<T extends string>(
  value: Responsive<T> | undefined,
  table: Record<Breakpoint, Record<T, string>>,
) {
  if (value === undefined) return [];
  if (typeof value === "string") return [table.base[value]];
  return (Object.keys(value) as Breakpoint[]).map((bp) => {
    const v = value[bp];
    return v === undefined ? undefined : table[bp][v];
  });
}

export const TONE = {
  foreground: "text-foreground",
  muted: "text-muted-foreground",
  destructive: "text-destructive",
  success: "text-success",
  warning: "text-warning",
  info: "text-info",
} as const;
