"use client";

import { AuditLog } from "@openstatus/icons";
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";

import {
  BlockWrapper,
  BlockWrapperSkeleton,
} from "@/components/content/layout/block-wrapper";
import {
  EmptyStateDescription,
  EmptyStateMedia,
  EmptyStateTitle,
} from "@/components/content/layout/empty-state";
import { DataTable } from "@/components/ui/data-table/data-table";
import { DataTableEmpty } from "@/components/ui/data-table/data-table-empty";
import { DataTablePaginationSimple } from "@/components/ui/data-table/data-table-pagination";
import { useTRPC } from "@/lib/trpc/client";

import { getColumns } from "./columns";

export function AuditLogsWrapper({
  monitorId,
  interval,
}: {
  monitorId: string;
  interval: number;
}) {
  const trpc = useTRPC();

  const { data: auditLogs, isLoading } = useQuery(
    trpc.tinybird.auditLog.queryOptions({ monitorId, interval }),
  );

  const { data: privateLocations } = useQuery(
    trpc.privateLocation.list.queryOptions(),
  );

  const columns = useMemo(
    () => getColumns(privateLocations),
    [privateLocations],
  );

  if (isLoading) {
    return <BlockWrapperSkeleton />;
  }

  const rows = auditLogs?.data ?? [];
  const table = (
    <DataTable
      columns={columns}
      data={rows}
      // an event's `id` names its monitor, so every row has the same one
      getRowId={(_, index) => String(index)}
      paginationComponent={DataTablePaginationSimple}
      emptyState={
        <DataTableEmpty>
          <EmptyStateMedia>
            <AuditLog />
          </EmptyStateMedia>
          <EmptyStateTitle>Nothing yet</EmptyStateTitle>
          <EmptyStateDescription>
            Status changes, downtime and sent alerts show up here.
          </EmptyStateDescription>
        </DataTableEmpty>
      }
    />
  );

  // the collapse overlay would sit on top of the empty state
  return rows.length ? <BlockWrapper>{table}</BlockWrapper> : table;
}

export default AuditLogsWrapper;
