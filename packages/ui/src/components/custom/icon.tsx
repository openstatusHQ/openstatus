import { type VariantProps, cva } from "class-variance-authority";
import type * as React from "react";

import { TONE } from "./layout";

const iconVariants = cva("shrink-0", {
  variants: {
    size: {
      "3": "size-3",
      "3.5": "size-3.5",
      "4": "size-4",
      "5": "size-5",
      "6": "size-6",
      "8": "size-8",
      "12": "size-12",
    },
    tone: TONE,
    /** Dimmed, for a secondary affordance like a select chevron. */
    dim: { true: "opacity-50" },
    /** Push to the far end of a row. */
    push: { true: "ml-auto" },
  },
  defaultVariants: { size: "4" },
});

export type IconProps = VariantProps<typeof iconVariants> & {
  icon: React.ComponentType<{ className?: string }>;
};

/** An icon at a size from the scale. Decorative: label the control, not the glyph. */
export function Icon({ icon: Glyph, size, tone, dim, push }: IconProps) {
  return (
    <Glyph aria-hidden className={iconVariants({ size, tone, dim, push })} />
  );
}
