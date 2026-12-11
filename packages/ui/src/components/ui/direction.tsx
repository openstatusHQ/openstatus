"use client";

import { Direction } from "radix-ui";

/**
 * Sets the reading direction for Radix primitives (tabs, menus, sliders),
 * which default to `ltr` unless told otherwise.
 */
export function DirectionProvider({
  dir,
  children,
}: {
  dir: "ltr" | "rtl";
  children?: React.ReactNode;
}) {
  return (
    <Direction.DirectionProvider dir={dir}>
      {children}
    </Direction.DirectionProvider>
  );
}
