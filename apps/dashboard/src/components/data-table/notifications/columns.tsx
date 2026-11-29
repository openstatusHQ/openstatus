"use client";

import type { RouterOutputs } from "@openstatus/api";
import { Stack } from "@openstatus/ui/components/custom/stack";
import type { ColumnDef } from "@tanstack/react-table";
import Link from "next/link";

import { TableCellBadge } from "@/components/common/table-cell/badge";
import { TableCellEmpty } from "@/components/common/table-cell/empty";
import { TableCellIconBadge } from "@/components/common/table-cell/icon-badge";
import { DataTableColumnHeader } from "@/components/ui/data-table/data-table-column-header";
import { type NotifierProvider, config } from "@/data/notifications.client";

import { DataTableRowActions } from "./data-table-row-actions";

type Notifier = RouterOutputs["notification"]["list"][number];

export const columns: ColumnDef<Notifier>[] = [
  {
    accessorKey: "name",
    header: ({ column }) => (
      <DataTableColumnHeader column={column} title="Name" />
    ),
    enableHiding: false,
  },
  {
    accessorKey: "provider",
    header: "Provider",
    enableSorting: false,
    enableHiding: false,
    cell: ({ row }) => {
      const provider = row.getValue("provider") as NotifierProvider;
      return (
        <TableCellIconBadge icon={config[provider].icon}>
          {config[provider].label}
        </TableCellIconBadge>
      );
    },
  },
  {
    accessorKey: "monitors",
    header: "Monitors",
    enableSorting: false,
    enableHiding: false,
    cell: ({ row }) => {
      const value = row.getValue("monitors");
      if (Array.isArray(value) && value.length > 0 && "name" in value[0]) {
        return (
          <Stack direction="row" wrap gap="1">
            {value.map((m) => (
              <Link href={`/monitors/${m.id}`} key={m.id}>
                <TableCellBadge value={m.name} />
              </Link>
            ))}
          </Stack>
        );
      }
      return <TableCellEmpty>No monitors</TableCellEmpty>;
    },
    meta: {
      cellClassName: "tabular-nums font-mono",
    },
  },
  {
    id: "actions",
    cell: ({ row }) => <DataTableRowActions row={row} />,
    meta: {
      cellClassName: "w-8",
    },
  },
];
