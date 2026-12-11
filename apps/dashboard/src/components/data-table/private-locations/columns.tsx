"use client";

import type { RouterOutputs } from "@openstatus/api";
import { Stack } from "@openstatus/ui/components/custom/stack";
import type { ColumnDef } from "@tanstack/react-table";
import Link from "next/link";

import { TableCellBadge } from "@/components/common/table-cell/badge";
import { TableCellDate } from "@/components/common/table-cell/date";
import { TableCellEmpty } from "@/components/common/table-cell/empty";
import { TableCellMetadata } from "@/components/common/table-cell/metadata";
import { TableCellText } from "@/components/common/table-cell/text";
import { DataTableColumnHeader } from "@/components/ui/data-table/data-table-column-header";
import { getPrivateLocationState } from "@/lib/private-location-state";

import { DataTableRowActions } from "./data-table-row-actions";

type PrivateLocation = RouterOutputs["privateLocation"]["list"][number];

export const columns: ColumnDef<PrivateLocation>[] = [
  {
    accessorKey: "name",
    header: ({ column }) => (
      <DataTableColumnHeader column={column} title="Name" />
    ),
    enableHiding: false,
  },
  {
    accessorKey: "status",
    header: ({ column }) => (
      <DataTableColumnHeader column={column} title="Status" />
    ),
    enableHiding: false,
    cell: ({ row }) => {
      const state = getPrivateLocationState(row.original);
      return (
        <Stack gap="0.5">
          <TableCellText value={state.label} mono tone={state.tone} />
          {state.hint ? (
            // Clamped to one line; the full hint is the hover title.
            <TableCellText
              value={state.hint}
              tone="muted"
              clamp
              title={state.hint}
            />
          ) : null}
        </Stack>
      );
    },
  },
  {
    accessorKey: "metadata",
    header: ({ column }) => (
      <DataTableColumnHeader column={column} title="Metadata" />
    ),
    enableSorting: false,
    enableHiding: true,
    cell: ({ row }) => <TableCellMetadata value={row.original.metadata} />,
  },
  {
    accessorKey: "lastSeenAt",
    header: ({ column }) => (
      <DataTableColumnHeader column={column} title="Last Seen At" />
    ),
    enableHiding: false,
    cell: ({ row }) => {
      const value = row.getValue("lastSeenAt");
      return <TableCellDate value={value} empty="Never" />;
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
