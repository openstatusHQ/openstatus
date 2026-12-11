"use client";

import type { RouterOutputs } from "@openstatus/api";
import { Tag } from "@openstatus/icons";
import type { Table } from "@tanstack/react-table";

import { DataTableFacetedFilter } from "@/components/ui/data-table/data-table-faceted-filter";
import {
  DataTableFilterBar,
  DataTableFilterInput,
  DataTableFilterReset,
} from "@/components/ui/data-table/data-table-filter-bar";

type Monitor = RouterOutputs["monitor"]["list"][number];
type MonitorTag = RouterOutputs["monitorTag"]["list"][number];

export interface MonitorDataTableToolbarProps {
  table: Table<Monitor>;
  tags: MonitorTag[];
}

export function MonitorDataTableToolbar({
  table,
  tags,
}: MonitorDataTableToolbarProps) {
  const isFiltered = table.getState().columnFilters.length > 0;

  return (
    <DataTableFilterBar>
      <DataTableFilterInput
        placeholder="Filter by name, url, type..."
        value={(table.getState().globalFilter as string) ?? ""}
        onChange={(event) => table.setGlobalFilter(event.target.value)}
      />
      {table.getColumn("tags") && (
        <DataTableFacetedFilter
          column={table.getColumn("tags")}
          title="Tags"
          options={tags.map((tag) => ({
            label: tag.name,
            value: tag.id,
          }))}
          icon={Tag}
        />
      )}
      {isFiltered && (
        <DataTableFilterReset onClick={() => table.resetColumnFilters()} />
      )}
    </DataTableFilterBar>
  );
}
