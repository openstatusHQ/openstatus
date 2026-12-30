import { type VariantProps, cva } from "class-variance-authority";

import { cn } from "@/lib/utils";

import { TableCellEmpty } from "./empty";

const textVariants = cva("", {
  variants: {
    mono: { true: "font-mono" },
    tone: {
      muted: "text-muted-foreground",
      success: "text-success",
      destructive: "text-destructive",
    },
    /** Cap the width and cut the overflow with an ellipsis. */
    clamp: { true: "max-w-[280px] truncate" },
  },
});

export function TableCellText({
  value,
  empty,
  mono,
  tone,
  clamp,
  className: classNameProp,
  ...props
}: React.ComponentProps<"div"> &
  VariantProps<typeof textVariants> & {
    value: unknown;
    empty?: string;
  }) {
  const className = cn(textVariants({ mono, tone, clamp }), classNameProp);
  if (typeof value === "string" && value.length > 0) {
    return (
      <div className={className} {...props}>
        {value}
      </div>
    );
  }
  if (typeof value === "number") {
    return (
      <div className={className} {...props}>
        {value}
      </div>
    );
  }
  return (
    <TableCellEmpty className={className} {...props}>
      {empty}
    </TableCellEmpty>
  );
}
