"use client";

import type { RouterOutputs } from "@openstatus/api";
import { Text } from "@openstatus/ui/components/custom/text";
import type { ColumnDef } from "@tanstack/react-table";

import { TableCellEmpty } from "@/components/common/table-cell/empty";
import { formatDate } from "@/lib/formatter";

import { DataTableRowActions } from "./data-table-row-actions";

type Invitation = RouterOutputs["invitation"]["list"][number];

export const columns: ColumnDef<Invitation>[] = [
  { accessorKey: "email", header: "Email" },
  { accessorKey: "role", header: "Role" },
  {
    accessorKey: "createdAt",
    header: "Created At",
    cell: ({ row }) =>
      row.original.createdAt ? (
        formatDate(row.original.createdAt)
      ) : (
        <TableCellEmpty>Unknown</TableCellEmpty>
      ),
  },
  {
    accessorKey: "expiresAt",
    header: "Expires At",
    cell: ({ row }) => formatDate(row.original.expiresAt),
  },
  {
    id: "actions",
    header: () => <Text srOnly>Actions</Text>,
    meta: { ghost: false },
    cell: ({ row }) => <DataTableRowActions row={row} />,
  },
];
