"use client";

import { format } from "date-fns";

import { HoverCardTimestamp } from "@/components/common/overlay/hover-card-timestamp";
import { useHydrated } from "@/hooks/use-hydrated";
import { formatDistanceToNowShort } from "@/lib/formatter";
import { cn } from "@/lib/utils";

import { TableCellEmpty } from "./empty";

export function TableCellDate({
  value,
  empty,
  className,
  formatStr = "LLL dd, y HH:mm:ss",
  tone = "muted",
  mono,
  relative,
  ...props
}: React.ComponentProps<"div"> & {
  value: unknown;
  formatStr?: string;
  empty?: string;
  tone?: "muted" | "foreground";
  mono?: boolean;
  /** "5m ago" instead of `formatStr`; the hover card keeps the exact time. */
  relative?: boolean;
}) {
  const text = cn(
    tone === "foreground" ? "text-foreground" : "text-muted-foreground",
    mono && "font-mono",
  );
  // local-time text differs between server and browser
  const hydrated = useHydrated();
  if (value instanceof Date) {
    return (
      <HoverCardTimestamp date={value}>
        <div className={cn(text, className)} {...props}>
          {hydrated
            ? relative
              ? formatDistanceToNowShort(value)
              : format(value, formatStr)
            : null}
        </div>
      </HoverCardTimestamp>
    );
  }
  if (typeof value === "string") {
    return (
      <div className={cn(text, className)} {...props}>
        {value}
      </div>
    );
  }
  return (
    <TableCellEmpty className={cn(mono && "font-mono", className)} {...props}>
      {empty}
    </TableCellEmpty>
  );
}
