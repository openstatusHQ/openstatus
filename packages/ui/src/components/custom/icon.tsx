import { cn } from "@openstatus/ui/lib/utils";
import type * as React from "react";

const SIZE = {
  "3": "size-3",
  "3.5": "size-3.5",
  "4": "size-4",
  "5": "size-5",
  "6": "size-6",
  "8": "size-8",
  "12": "size-12",
} as const;

const TONE = {
  foreground: "text-foreground",
  muted: "text-muted-foreground",
  destructive: "text-destructive",
  success: "text-success",
  warning: "text-warning",
  info: "text-info",
} as const;

export type IconProps = {
  icon: React.ComponentType<{ className?: string }>;
  size?: keyof typeof SIZE;
  tone?: keyof typeof TONE;
  /** Dimmed, for a secondary affordance like a select chevron. */
  dim?: boolean;
  /** Push to the far end of a row. */
  push?: boolean;
};

/** An icon at a size from the scale. Decorative: label the control, not the glyph. */
export function Icon({ icon: Glyph, size = "4", tone, dim, push }: IconProps) {
  return (
    <Glyph
      aria-hidden
      className={cn(
        "shrink-0",
        SIZE[size],
        tone && TONE[tone],
        dim && "opacity-50",
        push && "ml-auto",
      )}
    />
  );
}
