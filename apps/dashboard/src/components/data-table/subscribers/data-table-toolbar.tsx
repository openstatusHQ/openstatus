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

function filterAvailable<T extends { value: string }>(
  options: T[],
  facets: Map<string, number> | undefined,
) {
  if (!facets) return [];
  return options.filter((option) => facets.has(option.value));
}

export function SubscribersDataTableToolbar({
  table,
}: {
  table: Table<Subscriber>;
}) {
  const isFiltered = table.getState().columnFilters.length > 0;

  const statusFacets = table.getColumn("status")?.getFacetedUniqueValues();
  const sourceFacets = table.getColumn("source")?.getFacetedUniqueValues();

  const statusOptions = filterAvailable(STATUS_OPTIONS, statusFacets);
  const sourceOptions = filterAvailable(SOURCE_OPTIONS, sourceFacets);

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
        <DataTableFilterReset onClick={() => table.resetColumnFilters()} />
      )}
    </DataTableFilterBar>
  );
}
