import { cn } from "@/lib/utils";

import { TableCellEmpty } from "./empty";

const TONE = {
  muted: "text-muted-foreground",
  success: "text-success",
  destructive: "text-destructive",
} as const;

export function TableCellText({
  value,
  empty,
  mono,
  tone,
  clamp,
  className: classNameProp,
  ...props
}: React.ComponentProps<"div"> & {
  value: unknown;
  empty?: string;
  mono?: boolean;
  tone?: keyof typeof TONE;
  /** Cap the width and cut the overflow with an ellipsis. */
  clamp?: boolean;
}) {
  const className = cn(
    mono && "font-mono",
    tone && TONE[tone],
    clamp && "max-w-[280px] truncate",
    classNameProp,
  );
  if (typeof value === "string" && value.length > 0) {
    return (
      <div className={cn(className)} {...props}>
        {value}
      </div>
    );
  }
  if (typeof value === "number") {
    return (
      <div className={cn(className)} {...props}>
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
