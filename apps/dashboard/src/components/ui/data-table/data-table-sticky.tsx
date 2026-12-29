import {
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@openstatus/ui/components/ui/table";
import { cn } from "@openstatus/ui/lib/utils";
import { type Table, flexRender } from "@tanstack/react-table";

/**
 * A table that scrolls inside its own frame under a sticky header. The stock
 * `Table` wraps itself in an overflow container, which breaks `sticky`.
 */
export function DataTableSticky<TData>({
  table,
  onRowClick,
  footer,
  embedded,
}: {
  table: Table<TData>;
  onRowClick?: (row: TData) => void;
  /** A full-width last row, e.g. a streaming hint. */
  footer?: React.ReactNode;
  /** Drops the frame when a parent already draws it. */
  embedded?: boolean;
}) {
  return (
    <div
      data-slot="data-table-sticky"
      className={cn(
        "border-border bg-background overflow-auto rounded-md border md:min-h-0 md:flex-1",
        embedded && "rounded-none border-0",
      )}
    >
      <table className="w-full caption-bottom text-sm">
        <TableHeader className="bg-muted sticky top-0 z-10">
          {table.getHeaderGroups().map((headerGroup) => (
            <TableRow key={headerGroup.id} className="hover:bg-transparent">
              {headerGroup.headers.map((header) => (
                <TableHead key={header.id}>
                  {header.isPlaceholder
                    ? null
                    : flexRender(
                        header.column.columnDef.header,
                        header.getContext(),
                      )}
                </TableHead>
              ))}
            </TableRow>
          ))}
        </TableHeader>
        <TableBody>
          {table.getRowModel().rows.map((row) => (
            <TableRow
              key={row.id}
              className={cn(onRowClick && "cursor-pointer")}
              onClick={onRowClick ? () => onRowClick(row.original) : undefined}
            >
              {row.getVisibleCells().map((cell) => (
                <TableCell
                  key={cell.id}
                  className={cell.column.columnDef.meta?.cellClassName}
                >
                  {flexRender(cell.column.columnDef.cell, cell.getContext())}
                </TableCell>
              ))}
            </TableRow>
          ))}
          {footer ? (
            <TableRow className="hover:bg-transparent">
              <TableCell
                colSpan={table.getVisibleLeafColumns().length}
                className="text-muted-foreground text-center text-xs"
              >
                {footer}
              </TableCell>
            </TableRow>
          ) : null}
        </TableBody>
      </table>
    </div>
  );
}
