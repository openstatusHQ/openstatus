"use client";

import type { RouterOutputs } from "@openstatus/api";
import { Database, Account, Speed } from "@openstatus/icons";
import type { Table } from "@tanstack/react-table";

import { DataTableFacetedFilter } from "@/components/ui/data-table/data-table-faceted-filter";
import {
  DataTableFilterBar,
  DataTableFilterReset,
} from "@/components/ui/data-table/data-table-filter-bar";

type AuditLog = RouterOutputs["auditLog"]["list"]["items"][number];

const ACTOR_TYPE_LABELS: Record<string, string> = {
  user: "User",
  apiKey: "API Key",
  slack: "Slack",
  system: "System",
  subscriber: "Subscriber",
  mcp: "MCP",
};

function toOptions(values: Iterable<string>, labels?: Record<string, string>) {
  return Array.from(new Set(values))
    .filter(Boolean)
    .sort()
    .map((value) => ({ label: labels?.[value] ?? value, value }));
}

export function AuditLogsDataTableToolbar({
  table,
}: {
  table: Table<AuditLog>;
}) {
  const isFiltered = table.getState().columnFilters.length > 0;

  const actionFacets = table.getColumn("action")?.getFacetedUniqueValues();
  const actorTypeFacets = table
    .getColumn("actorType")
    ?.getFacetedUniqueValues();
  const entityTypeFacets = table
    .getColumn("entityType")
    ?.getFacetedUniqueValues();

  const actionOptions = toOptions(actionFacets?.keys() ?? []);
  const actorTypeOptions = toOptions(
    actorTypeFacets?.keys() ?? [],
    ACTOR_TYPE_LABELS,
  );
  const entityTypeOptions = toOptions(entityTypeFacets?.keys() ?? []);

  return (
    <DataTableFilterBar>
      {table.getColumn("actorType") && actorTypeOptions.length > 0 && (
        <DataTableFacetedFilter
          column={table.getColumn("actorType")}
          title="Actor type"
          options={actorTypeOptions}
          icon={Account}
        />
      )}
      {table.getColumn("action") && actionOptions.length > 0 && (
        <DataTableFacetedFilter
          column={table.getColumn("action")}
          title="Action"
          options={actionOptions}
          icon={Speed}
        />
      )}
      {table.getColumn("entityType") && entityTypeOptions.length > 0 && (
        <DataTableFacetedFilter
          column={table.getColumn("entityType")}
          title="Entity type"
          options={entityTypeOptions}
          icon={Database}
        />
      )}
      {isFiltered && (
        <DataTableFilterReset onClick={() => table.resetColumnFilters()} />
      )}
    </DataTableFilterBar>
  );
}
