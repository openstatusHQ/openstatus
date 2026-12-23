"use client";

import type { RouterOutputs } from "@openstatus/api";
import type { ColumnDef } from "@tanstack/react-table";

import { StatusBadge } from "@/components/common/status/badge";
import { TableCellDate } from "@/components/common/table-cell/date";
import { TableCellText } from "@/components/common/table-cell/text";
import {
  alertEventResultSummary,
  alertEventStatusConfig,
} from "@/data/alert-sources.client";

export type AlertEventRow = NonNullable<
  RouterOutputs["alertSource"]["listEvents"]
>[number];

export const columns: ColumnDef<AlertEventRow>[] = [
  {
    accessorKey: "status",
    header: "Status",
    cell: ({ row }) => {
      const status = alertEventStatusConfig[row.original.status];
      return <StatusBadge variant={status.variant}>{status.label}</StatusBadge>;
    },
  },
  {
    id: "result",
    header: "Result",
    meta: { cellClassName: "max-w-[320px]" },
    cell: ({ row }) =>
      row.original.error ? (
        <TableCellText value={row.original.error} tone="destructive" clamp />
      ) : (
        <TableCellText
          value={alertEventResultSummary(row.original.result)}
          tone="muted"
        />
      ),
  },
  {
    accessorKey: "receivedAt",
    header: "Received",
    meta: { headerClassName: "text-right", cellClassName: "text-right" },
    cell: ({ row }) => (
      <TableCellDate value={row.original.receivedAt} relative mono />
    ),
  },
];
