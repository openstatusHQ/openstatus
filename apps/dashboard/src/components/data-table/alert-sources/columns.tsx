"use client";

import type { RouterOutputs } from "@openstatus/api";
import { Text } from "@openstatus/ui/components/custom/text";
import type { ColumnDef } from "@tanstack/react-table";

import { StatusBadge } from "@/components/common/status/badge";
import { TableCellDate } from "@/components/common/table-cell/date";
import { TableCellLink } from "@/components/common/table-cell/link";
import { TableCellText } from "@/components/common/table-cell/text";

import { DataTableRowActions } from "./data-table-row-actions";

export type AlertSourceRow = NonNullable<
  RouterOutputs["alertSource"]["list"]
>[number] & {
  kindLabel: string;
  /** The paths its alerts start, by name. */
  starts: string[];
};

export const columns: ColumnDef<AlertSourceRow>[] = [
  {
    accessorKey: "name",
    header: "Name",
    meta: { cellClassName: "max-w-[260px]" },
    cell: ({ row }) => (
      <TableCellLink
        href={`/on-call/sources/${row.original.id}`}
        value={row.original.name}
      />
    ),
  },
  {
    accessorKey: "kind",
    header: "Kind",
    cell: ({ row }) => <TableCellText value={row.original.kindLabel} />,
  },
  {
    accessorKey: "status",
    header: "Status",
    cell: ({ row }) =>
      row.original.status === "active" ? (
        <StatusBadge variant="success" dot>
          Active
        </StatusBadge>
      ) : (
        <StatusBadge variant="default" dot>
          Disabled
        </StatusBadge>
      ),
  },
  {
    id: "starts",
    header: "Starts",
    cell: ({ row }) => {
      const [first, ...rest] = row.original.starts;
      return (
        <TableCellText
          value={
            first === undefined
              ? undefined
              : rest.length > 0
                ? `${first} +${rest.length}`
                : first
          }
          title={row.original.starts.join(", ")}
          // an alert that starts nothing notifies nobody: worth saying
          empty="No path"
          clamp
        />
      );
    },
  },
  {
    accessorKey: "lastReceivedAt",
    header: "Last received",
    meta: { headerClassName: "text-right", cellClassName: "text-right" },
    cell: ({ row }) => (
      <TableCellDate
        value={row.original.lastReceivedAt}
        empty="No alert yet"
        relative
        mono
      />
    ),
  },
  {
    id: "actions",
    header: () => <Text srOnly>Actions</Text>,
    meta: { ghost: false },
    cell: ({ row }) => <DataTableRowActions row={row} />,
  },
];
