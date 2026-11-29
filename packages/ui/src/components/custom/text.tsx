import { cn } from "@openstatus/ui/lib/utils";

import { type ElementProps, type PlacementProps, placement } from "./layout";

const SIZE = {
  "2xs": "text-[10px]",
  xs: "text-xs",
  sm: "text-sm",
  base: "text-base",
  lg: "text-lg",
  xl: "text-xl",
  "2xl": "text-2xl",
  "3xl": "text-3xl",
  "4xl": "text-4xl",
} as const;

const TONE = {
  foreground: "text-foreground",
  muted: "text-muted-foreground",
  destructive: "text-destructive",
  success: "text-success",
  warning: "text-warning",
  info: "text-info",
} as const;

const WEIGHT = {
  normal: "font-normal",
  medium: "font-medium",
  semibold: "font-semibold",
  bold: "font-bold",
} as const;

const FONT = {
  sans: "font-sans",
  mono: "font-mono",
  "commit-mono": "font-commit-mono",
  cal: "font-cal",
} as const;

const ALIGN = {
  left: "text-left",
  center: "text-center",
  right: "text-right",
} as const;

const WRAP = {
  nowrap: "whitespace-nowrap",
  pretty: "text-pretty",
  balance: "text-balance",
  break: "break-words",
  pre: "whitespace-pre-wrap",
} as const;

const TRANSFORM = {
  capitalize: "capitalize",
  uppercase: "uppercase",
} as const;

type TextElement =
  | "span"
  | "p"
  | "div"
  | "h1"
  | "h2"
  | "h3"
  | "h4"
  | "strong"
  | "small"
  | "dt"
  | "dd"
  | "li"
  | "time"
  | "label";

export type TextProps = ElementProps &
  PlacementProps & {
    as?: TextElement;
    size?: keyof typeof SIZE;
    tone?: keyof typeof TONE;
    weight?: keyof typeof WEIGHT;
    font?: keyof typeof FONT;
    align?: keyof typeof ALIGN;
    wrap?: keyof typeof WRAP;
    transform?: keyof typeof TRANSFORM;
    /** One line with an ellipsis. Needs a `grow` or `min-w-0` parent in a row. */
    truncate?: boolean;
    /** Fixed-width digits, for numbers that change or line up in a column. */
    tabular?: boolean;
    /** Line height equal to the font size, for a title above a description. */
    tight?: boolean;
    /** Screen readers only. */
    srOnly?: boolean;
    htmlFor?: string;
    dateTime?: string;
  };

/** Text with type and colour from the token scale. Inherits what it does not set. */
export function Text({
  as: Tag = "span",
  size,
  tone,
  weight,
  font,
  align,
  wrap,
  transform,
  truncate,
  tabular,
  tight,
  srOnly,
  grow,
  shrink,
  fill,
  push,
  ...props
}: TextProps) {
  return (
    <Tag
      data-slot="text"
      className={cn(
        size && SIZE[size],
        tone && TONE[tone],
        weight && WEIGHT[weight],
        font && FONT[font],
        align && ALIGN[align],
        wrap && WRAP[wrap],
        transform && TRANSFORM[transform],
        truncate && "truncate",
        tabular && "tabular-nums",
        tight && "leading-none",
        srOnly && "sr-only",
        placement({ grow, shrink, fill, push }),
      )}
      {...props}
    />
  );
}
