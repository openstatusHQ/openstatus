import { type VariantProps, cva } from "class-variance-authority";

import { type ElementProps, PLACEMENT, TONE } from "./layout";

const textVariants = cva("", {
  variants: {
    size: {
      "2xs": "text-[10px]",
      xs: "text-xs",
      sm: "text-sm",
      base: "text-base",
      lg: "text-lg",
      xl: "text-xl",
      "2xl": "text-2xl",
      "3xl": "text-3xl",
      "4xl": "text-4xl",
    },
    tone: TONE,
    weight: {
      normal: "font-normal",
      medium: "font-medium",
      semibold: "font-semibold",
      bold: "font-bold",
    },
    font: {
      sans: "font-sans",
      mono: "font-mono",
      "commit-mono": "font-commit-mono",
      cal: "font-cal",
    },
    align: {
      left: "text-left",
      center: "text-center",
      right: "text-right",
    },
    wrap: {
      nowrap: "whitespace-nowrap",
      pretty: "text-pretty",
      balance: "text-balance",
      break: "break-words",
      pre: "whitespace-pre-wrap",
    },
    transform: {
      capitalize: "capitalize",
      uppercase: "uppercase",
    },
    /** One line with an ellipsis. Needs a `grow` or `min-w-0` parent in a row. */
    truncate: { true: "truncate" },
    /** Fixed-width digits, for numbers that change or line up in a column. */
    tabular: { true: "tabular-nums" },
    /** Line height equal to the font size, for a title above a description. */
    tight: { true: "leading-none" },
    /** Screen readers only. */
    srOnly: { true: "sr-only" },
    ...PLACEMENT,
  },
});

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
  VariantProps<typeof textVariants> & {
    as?: TextElement;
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
      {...props}
      data-slot="text"
      className={textVariants({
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
      })}
    />
  );
}
