"use client";

import { Api, TableProperties } from "@openstatus/icons";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
} from "@openstatus/ui/components/ui/table";
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@openstatus/ui/components/ui/tabs";
import { cn } from "@openstatus/ui/lib/utils";

/**
 * A two-column table of labels and mono values, for the details of one record:
 *
 *   <KeyValueTable>
 *     <KeyValueTableSection>Request</KeyValueTableSection>
 *     <KeyValueTableRow label="URL">{url}</KeyValueTableRow>
 *     <KeyValueTableBlock>
 *       <KeyValueTablePre>{body}</KeyValueTablePre>
 *     </KeyValueTableBlock>
 *   </KeyValueTable>
 */
export function KeyValueTable({ children }: { children: React.ReactNode }) {
  return (
    <Table className="table-fixed">
      <colgroup>
        <col className="w-1/3" />
        <col className="w-2/3" />
      </colgroup>
      <TableBody>{children}</TableBody>
    </Table>
  );
}

export function KeyValueTableSection({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <TableRow>
      <TableHead colSpan={2}>{children}</TableHead>
    </TableRow>
  );
}

const LABEL_OVERFLOW = {
  truncate: "truncate",
  scroll: "overflow-x-auto",
} as const;

export function KeyValueTableRow({
  label,
  labelOverflow,
  inline,
  children,
}: {
  label: React.ReactNode;
  /** What a label wider than its column does; `truncate` adds a title. */
  labelOverflow?: keyof typeof LABEL_OVERFLOW;
  /** Lay an icon and its text out on one line. */
  inline?: boolean;
  children: React.ReactNode;
}) {
  return (
    <TableRow className="[&>:not(:last-child)]:border-r">
      <TableHead
        className={cn(
          "bg-muted/50 text-muted-foreground font-normal",
          labelOverflow && LABEL_OVERFLOW[labelOverflow],
        )}
        title={
          labelOverflow === "truncate" && typeof label === "string"
            ? label
            : undefined
        }
      >
        {label}
      </TableHead>
      <TableCell
        className={cn(
          "max-w-full overflow-x-auto font-mono whitespace-normal",
          inline && "inline-flex gap-1",
        )}
      >
        {children}
      </TableCell>
    </TableRow>
  );
}

/** A full-width row without padding, for a `KeyValueTablePre` or a nested table. */
export function KeyValueTableBlock({
  hover = true,
  children,
}: {
  hover?: boolean;
  children: React.ReactNode;
}) {
  return (
    <TableRow className={hover ? undefined : "hover:bg-transparent"}>
      <TableCell colSpan={2} className="p-0">
        {children}
      </TableCell>
    </TableRow>
  );
}

const PRE_PADDING = { sm: "p-2", md: "p-4" } as const;

export function KeyValueTablePre({
  padding = "sm",
  children,
}: {
  padding?: keyof typeof PRE_PADDING;
  children: React.ReactNode;
}) {
  return (
    <pre
      data-slot="key-value-table-pre"
      className={cn(
        "bg-muted/50 max-w-full overflow-x-auto rounded-none font-mono text-sm whitespace-pre-wrap",
        PRE_PADDING[padding],
      )}
    >
      {children}
    </pre>
  );
}

/** A muted line in a `KeyValueTableBlock` when there is nothing to list. */
export function KeyValueTableNote({ children }: { children: React.ReactNode }) {
  return (
    <div
      data-slot="key-value-table-note"
      className="text-muted-foreground p-2 font-mono text-sm"
    >
      {children}
    </div>
  );
}

/** Switches a `KeyValueTableBlock` between a nested table and the raw JSON. */
export function KeyValueTableTabs({ children }: { children: React.ReactNode }) {
  return (
    <Tabs defaultValue="table" className="w-full gap-0">
      <TabsList className="w-full justify-start rounded-none border-b px-2">
        <TabsTrigger value="table">
          <TableProperties className="size-3 rotate-180" />
        </TabsTrigger>
        <TabsTrigger value="raw">
          <Api className="size-3" />
        </TabsTrigger>
      </TabsList>
      {children}
    </Tabs>
  );
}

export function KeyValueTableTabsPanel(
  props: Omit<React.ComponentProps<typeof TabsContent>, "value"> & {
    value: "table" | "raw";
  },
) {
  return <TabsContent {...props} />;
}

/** A value as its share of a total: percentage, value and a bar in the chart color of `index`. */
export function KeyValueTableShare({
  share,
  percentage,
  value,
  index,
}: {
  /** 0 to 1. */
  share: number;
  percentage: React.ReactNode;
  value: React.ReactNode;
  index: number;
}) {
  return (
    <div className="flex items-center justify-between gap-2">
      <div className="flex-1">
        <span className="text-muted-foreground">{percentage}</span>
      </div>
      <div className="flex w-full flex-1 items-center justify-end gap-2">
        <span className="text-muted-foreground text-nowrap">{value}</span>
        <div
          className="h-4"
          style={{
            width: `${share * 100}%`,
            backgroundColor: `var(--chart-${index + 1})`,
          }}
        />
      </div>
    </div>
  );
}
