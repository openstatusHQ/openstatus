"use client";

import type { RouterOutputs } from "@openstatus/api";
import type { ColumnDef } from "@tanstack/react-table";

import {
  TableCellActor,
  TableCellActorName,
} from "@/components/common/table-cell/actor";
import { TableCellDate } from "@/components/common/table-cell/date";
import { TableCellEmpty } from "@/components/common/table-cell/empty";
import { TableCellSecret } from "@/components/common/table-cell/secret";
import { TableCellText } from "@/components/common/table-cell/text";
import { UserAvatar } from "@/components/common/user-avatar";
import { DataTableColumnHeader } from "@/components/ui/data-table/data-table-column-header";

import { DataTableRowActions } from "./data-table-row-actions";

type EnvironmentVariable = RouterOutputs["environmentVariable"]["list"][number];

export const columns: ColumnDef<EnvironmentVariable>[] = [
  {
    accessorKey: "key",
    header: ({ column }) => (
      <DataTableColumnHeader column={column} title="Key" />
    ),
    enableHiding: false,
    cell: ({ row }) => <TableCellText value={row.original.key} mono />,
  },
  {
    accessorKey: "value",
    header: "Value",
    enableSorting: false,
    enableHiding: false,
    cell: ({ row }) => (
      <TableCellSecret value={row.original.value} visible="end" />
    ),
  },
  {
    accessorKey: "updatedAt",
    header: ({ column }) => (
      <DataTableColumnHeader column={column} title="Updated" />
    ),
    enableHiding: false,
    cell: ({ row }) => (
      <TableCellDate value={row.original.updatedAt} relative mono />
    ),
  },
  {
    id: "updatedBy",
    header: "Updated by",
    enableSorting: false,
    enableHiding: false,
    cell: ({ row }) => {
      const user = row.original.updatedByUser ?? row.original.createdByUser;
      if (!user) return <TableCellEmpty label="Unknown user" />;
      const name = user.name ?? user.email ?? "Unknown";
      return (
        <TableCellActor>
          <UserAvatar name={name} src={user.photoUrl} />
          <TableCellActorName>{name}</TableCellActorName>
        </TableCellActor>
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
