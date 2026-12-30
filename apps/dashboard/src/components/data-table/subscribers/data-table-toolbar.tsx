"use client";

import type { RouterOutputs } from "@openstatus/api";
import type { Table } from "@tanstack/react-table";

import { SearchField } from "@/components/common/inline/search-field";
import { DataTableFacetedFilter } from "@/components/ui/data-table/data-table-faceted-filter";
import {
  DataTableFilterBar,
  DataTableFilterReset,
} from "@/components/ui/data-table/data-table-filter-bar";

type Subscriber = RouterOutputs["pageSubscriber"]["list"][number];

const STATUS_OPTIONS = [
  { label: "Active", value: "active" },
  { label: "Pending", value: "pending" },
  { label: "Unsubscribed", value: "unsubscribed" },
];

const SOURCE_OPTIONS = [
  { label: "Self-signup", value: "self_signup" },
  { label: "Vendor", value: "vendor" },
  { label: "Import", value: "import" },
];

// From every row, not the rows the search left: a chip must not vanish, with
// its filter still on, because the search matches nothing. Nor because its last
// row was deleted: what is selected stays an option.
function filterAvailable<T extends { value: string }>(
  options: T[],
  table: Table<Subscriber>,
  columnId: string,
) {
  const selected = table.getColumn(columnId)?.getFilterValue();
  const available = new Set([
    ...table.getCoreRowModel().rows.map((row) => row.getValue(columnId)),
    ...(Array.isArray(selected) ? selected : []),
  ]);
  return options.filter((option) => available.has(option.value));
}

export function SubscribersDataTableToolbar({
  table,
}: {
  table: Table<Subscriber>;
}) {
  // the search counts as a filter: Reset shows for it and clears it
  const isFiltered =
    table.getState().columnFilters.length > 0 ||
    Boolean(table.getState().globalFilter);

  const statusOptions = filterAvailable(STATUS_OPTIONS, table, "status");
  const sourceOptions = filterAvailable(SOURCE_OPTIONS, table, "source");

  return (
    <DataTableFilterBar>
      <SearchField
        aria-label="Search subscribers"
        placeholder="Search by name, email, url..."
        value={(table.getState().globalFilter as string) ?? ""}
        onValueChange={(value) => table.setGlobalFilter(value)}
      />
      {table.getColumn("status") && statusOptions.length > 0 && (
        <DataTableFacetedFilter
          column={table.getColumn("status")}
          title="Status"
          options={statusOptions}
        />
      )}
      {table.getColumn("source") && sourceOptions.length > 0 && (
        <DataTableFacetedFilter
          column={table.getColumn("source")}
          title="Source"
          options={sourceOptions}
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
