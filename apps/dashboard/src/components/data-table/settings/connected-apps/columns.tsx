"use client";

import type { RouterOutputs } from "@openstatus/api";
import { Text } from "@openstatus/ui/components/custom/text";
import type { ColumnDef } from "@tanstack/react-table";

import { ScopeBadge } from "@/components/common/badge/scope-badge";
import { TableCellEmpty } from "@/components/common/table-cell/empty";
import { formatDate } from "@/lib/formatter";

import { DataTableRowActions } from "./data-table-row-actions";

type Grant = RouterOutputs["oauth"]["listGrants"][number];

function userLabel(user: Grant["user"]): string {
  if (!user) return "Removed user";
  const name = [user.firstName, user.lastName].filter(Boolean).join(" ");
  return name || user.email || `User ${user.id}`;
}

export const columns: ColumnDef<Grant>[] = [
  {
    accessorKey: "clientName",
    header: "App",
    meta: { cellClassName: "font-medium" },
  },
  {
    accessorKey: "scope",
    header: "Access",
    cell: ({ row }) => <ScopeBadge scopes={row.original.scope} />,
  },
  {
    id: "user",
    header: "Connected by",
    meta: { cellClassName: "text-muted-foreground max-w-[200px] truncate" },
    cell: ({ row }) => userLabel(row.original.user),
  },
  {
    accessorKey: "createdAt",
    header: "Connected",
    meta: { cellClassName: "text-sm" },
    cell: ({ row }) =>
      row.original.createdAt ? (
        formatDate(row.original.createdAt)
      ) : (
        <TableCellEmpty>Unknown</TableCellEmpty>
      ),
  },
  {
    accessorKey: "lastUsedAt",
    header: "Last used",
    meta: { cellClassName: "text-sm" },
    cell: ({ row }) =>
      row.original.lastUsedAt ? (
        formatDate(row.original.lastUsedAt)
      ) : (
        <TableCellEmpty>Never</TableCellEmpty>
      ),
  },
  {
    id: "actions",
    header: () => <Text srOnly>Actions</Text>,
    meta: { ghost: false },
    cell: ({ row }) => <DataTableRowActions row={row} />,
  },
];
