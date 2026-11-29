"use client";

import type { RouterOutputs } from "@openstatus/api";
import { Text } from "@openstatus/ui/components/custom/text";
import type { ColumnDef } from "@tanstack/react-table";

import { ScopeBadge } from "@/components/common/badge/scope-badge";
import { InlineCode } from "@/components/common/inline/inline-code";
import { TableCellEmpty } from "@/components/common/table-cell/empty";
import { formatDate } from "@/lib/formatter";

import { DataTableRowActions } from "./data-table-row-actions";

type ApiKey = RouterOutputs["apiKey"]["list"][number];

export const columns: ColumnDef<ApiKey>[] = [
  {
    accessorKey: "name",
    header: "Name",
    meta: { cellClassName: "font-medium" },
  },
  {
    accessorKey: "description",
    header: "Description",
    meta: { cellClassName: "text-muted-foreground max-w-[200px] truncate" },
    cell: ({ row }) =>
      row.original.description ? (
        row.original.description
      ) : (
        <TableCellEmpty>No description</TableCellEmpty>
      ),
  },
  {
    accessorKey: "prefix",
    header: "Prefix",
    cell: ({ row }) => (
      <InlineCode size="xs">{row.original.prefix}...</InlineCode>
    ),
  },
  {
    accessorKey: "scopes",
    header: "Access",
    cell: ({ row }) => <ScopeBadge scopes={row.original.scopes} />,
  },
  {
    accessorKey: "expiresAt",
    header: "Expires",
    meta: { cellClassName: "text-sm" },
    cell: ({ row }) =>
      row.original.expiresAt ? (
        formatDate(row.original.expiresAt)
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
