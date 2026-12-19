"use client";

import type { RouterOutputs } from "@openstatus/api";
import type { Table } from "@tanstack/react-table";

import { SearchField } from "@/components/common/inline/search-field";
import { DataTableFacetedFilter } from "@/components/ui/data-table/data-table-faceted-filter";
import {
  DataTableFilterBar,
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
  // the search counts as a filter: Reset shows for it and clears it
  const isFiltered =
    table.getState().columnFilters.length > 0 ||
    Boolean(table.getState().globalFilter);

  return (
    <DataTableFilterBar>
      <SearchField
        placeholder="Filter by name, url, type..."
        value={(table.getState().globalFilter as string) ?? ""}
        onValueChange={(value) => table.setGlobalFilter(value)}
      />
      {table.getColumn("tags") && (
        <DataTableFacetedFilter
          column={table.getColumn("tags")}
          title="Tags"
          options={tags.map((tag) => ({
            label: tag.name,
            value: tag.id,
            color: tag.color,
          }))}
        />
      )}
      {isFiltered && (
        <DataTableFilterReset
          onClick={() => {
            table.resetColumnFilters();
            table.setGlobalFilter("");
          }}
        />
      )}
    </DataTableFilterBar>
  );
}
