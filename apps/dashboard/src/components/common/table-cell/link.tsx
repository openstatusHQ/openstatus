import { ArrowUpRight } from "@openstatus/icons";

import { Link } from "@/components/common/link/link";
import { cn } from "@/lib/utils";

import { TableCellEmpty } from "./empty";

/**
 * A cell-wide `Link`; external targets get a glyph. A blank string stays a link
 * (muted `empty` text) so the row opens; a non-string renders no link. A
 * `description` is a second, muted line inside the same link.
 */
export function TableCellLink({
  value,
  empty,
  description,
  leading,
  className,
  ...props
}: React.ComponentProps<typeof Link> & {
  value: unknown;
  empty?: string;
  description?: string | null;
  /** A small mark before the text, e.g. a favicon. */
  leading?: React.ReactNode;
}) {
  if (typeof value !== "string")
    return <TableCellEmpty>{empty}</TableCellEmpty>;
  const isExternal = props.href?.toString().startsWith("http");
  const blank = value.trim() === "";
  const label = (
    <span className="flex min-w-0 items-center gap-1">
      {leading ? (
        <span className="mr-1 flex shrink-0 items-center">{leading}</span>
      ) : null}
      <span className="truncate">{blank ? (empty ?? "No text") : value}</span>
      {isExternal ? (
        <ArrowUpRight className="text-muted-foreground size-4 shrink-0" />
      ) : null}
    </span>
  );
  return (
    <Link
      className={cn(
        // fills the cell so the whole column is the hit area, not just the words
        "flex w-full",
        description ? "flex-col gap-0.5" : "items-center",
        blank && "text-muted-foreground/50 font-normal",
        className,
      )}
      {...props}
    >
      {label}
      {description ? (
        <span className="text-muted-foreground truncate text-xs font-normal">
          {description}
        </span>
      ) : null}
    </Link>
  );
}
