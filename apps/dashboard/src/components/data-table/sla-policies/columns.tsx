"use client";

import type { RouterOutputs } from "@openstatus/api";
import { Stack } from "@openstatus/ui/components/custom/stack";
import type { ColumnDef } from "@tanstack/react-table";
import Link from "next/link";

import { TableCellBadge } from "@/components/common/table-cell/badge";
import { TableCellEmpty } from "@/components/common/table-cell/empty";
import { TableCellText } from "@/components/common/table-cell/text";
import { DataTableColumnHeader } from "@/components/ui/data-table/data-table-column-header";
import {
  formatSlaTarget,
  slaPolicyTypeLabels,
} from "@/data/sla-policies.client";

import { DataTableRowActions } from "./data-table-row-actions";

type SlaPolicy = RouterOutputs["slaPolicy"]["list"][number];

export const columns: ColumnDef<SlaPolicy>[] = [
  {
    accessorKey: "name",
    header: ({ column }) => (
      <DataTableColumnHeader column={column} title="Name" />
    ),
    enableHiding: false,
  },
  {
    accessorKey: "type",
    header: "Applies to",
    enableSorting: false,
    enableHiding: false,
    cell: ({ row }) => (
      <TableCellText value={slaPolicyTypeLabels[row.original.type]} />
    ),
  },
  {
    accessorKey: "target",
    header: ({ column }) => (
      <DataTableColumnHeader column={column} title="Target" />
    ),
    enableHiding: false,
    cell: ({ row }) => (
      <TableCellText value={formatSlaTarget(row.original.target)} mono />
    ),
  },
  {
    id: "attached",
    header: "Attached to",
    enableSorting: false,
    enableHiding: false,
    cell: ({ row }) => {
      const { pages, monitors, isDefault } = row.original;
      if (pages.length === 0 && monitors.length === 0 && !isDefault) {
        return <TableCellEmpty>Nothing yet</TableCellEmpty>;
      }
      return (
        <Stack direction="row" wrap gap="1">
          {isDefault ? <TableCellBadge value="Workspace default" /> : null}
          {pages.map((p) => (
            <Link href={`/status-pages/${p.id}/history`} key={`p-${p.id}`}>
              <TableCellBadge value={p.title} />
            </Link>
          ))}
          {monitors.map((m) => (
            <Link href={`/monitors/${m.id}/history`} key={`m-${m.id}`}>
              <TableCellBadge value={m.name} />
            </Link>
          ))}
        </Stack>
      );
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
