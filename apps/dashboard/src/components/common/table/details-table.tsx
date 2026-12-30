import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
} from "@openstatus/ui/components/ui/table";
import { cn } from "@openstatus/ui/lib/utils";
import { Fragment, type ReactNode } from "react";

export type DetailsRow = {
  label: string;
  value: ReactNode;
};

export type DetailsSection = {
  title?: string;
  rows: DetailsRow[];
};

export type DetailsTableData = {
  sections: DetailsSection[];
  empty?: string;
};

export function DetailsTable({ sections, empty }: DetailsTableData) {
  const total = sections.reduce((acc, s) => acc + s.rows.length, 0);
  if (total === 0) {
    return (
      <div className="bg-background text-muted-foreground rounded-md border p-3 text-sm">
        {empty ?? "No details to show."}
      </div>
    );
  }
  return (
    <div className="bg-background overflow-hidden rounded-md border">
      <Table>
        <TableBody>
          {sections.map((section, sIdx) => (
            <Fragment key={section.title ?? sIdx}>
              {section.title ? (
                <TableRow className="hover:bg-transparent">
                  <TableHead colSpan={2}>{section.title}</TableHead>
                </TableRow>
              ) : null}
              {section.rows.map((row) => (
                <TableRow
                  key={`${sIdx}-${row.label}`}
                  className="group/row hover:bg-transparent"
                >
                  <TableHead className="bg-muted/40 text-muted-foreground w-1/3 border-r font-mono">
                    {row.label}
                  </TableHead>
                  <TableCell className="font-mono break-words whitespace-normal">
                    {row.value}
                  </TableCell>
                </TableRow>
              ))}
            </Fragment>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

/** A raw multi-line value (headers, a response body) in a details row. */
export function DetailsTablePre({
  className,
  ...props
}: React.ComponentProps<"pre">) {
  return (
    <pre
      data-slot="details-table-pre"
      className={cn("text-foreground break-all whitespace-pre-wrap", className)}
      {...props}
    />
  );
}

/** A value as its share of a total: percentage, value and a bar in the chart color of `index`. */
export function DetailsTableShare({
  share,
  percentage,
  value,
  index,
}: {
  /** 0 to 1. */
  share: number;
  percentage: ReactNode;
  value: ReactNode;
  index: number;
}) {
  return (
    <div
      data-slot="details-table-share"
      className="flex items-center justify-between gap-3"
    >
      <span className="text-muted-foreground">{percentage}</span>
      <div className="flex flex-1 items-center justify-end gap-1">
        <span className="text-muted-foreground text-nowrap">{value}</span>
        <div
          className="h-3"
          style={{
            width: `${share * 100}%`,
            backgroundColor: `var(--chart-${index + 1})`,
          }}
        />
      </div>
    </div>
  );
}
