"use client";

import type { RouterOutputs } from "@openstatus/api";
import type { ColumnDef } from "@tanstack/react-table";

import { TableCellEmpty } from "@/components/common/table-cell/empty";
import { TableCellFavicon } from "@/components/common/table-cell/favicon";
import { TableCellLink } from "@/components/common/table-cell/link";
import { TableCellText } from "@/components/common/table-cell/text";

import { DataTableRowActions } from "./data-table-row-actions";

type StatusPage = RouterOutputs["page"]["list"][number];

export const columns: ColumnDef<StatusPage>[] = [
  {
    accessorKey: "title",
    header: "Title",
    cell: ({ row }) => {
      return (
        <TableCellLink
          href={`/status-pages/${row.original.id}/status-reports`}
          value={row.getValue("title")}
        />
      );
    },
    enableSorting: false,
    enableHiding: false,
    meta: {
      cellClassName: "max-w-[150px] min-w-max",
    },
  },
  {
    accessorKey: "icon",
    header: "Favicon",
    cell: ({ row }) => {
      const value = row.getValue("icon");
      if (!value || typeof value !== "string")
        return <TableCellEmpty>No favicon</TableCellEmpty>;
      return (
        <TableCellFavicon
          src={`${value}`}
          alt={`Favicon for ${row.getValue("title")}`}
        />
      );
    },
    enableSorting: false,
    enableHiding: false,
  },
  {
    accessorKey: "slug",
    header: "Slug",
    cell: ({ row }) => {
      const domain = row.getValue("domain");
      const slug = row.getValue("slug");
      return (
        <TableCellLink
          href={domain ? `https://${domain}` : `https://${slug}.openstatus.dev`}
          value={slug}
        />
      );
    },
    enableSorting: false,
    enableHiding: false,
    meta: {
      cellClassName: "font-mono",
    },
  },
  {
    accessorKey: "domain",
    accessorFn: (row) => row.customDomain,
    header: "Domain",
    cell: ({ row }) => {
      const value = row.getValue("domain");
      if (typeof value !== "string")
        return <TableCellEmpty>No domain</TableCellEmpty>;
      return <TableCellText value={value} mono />;
    },
    enableSorting: false,
    enableHiding: false,
  },
  {
    id: "actions",
    cell: ({ row }) => <DataTableRowActions row={row} />,
    meta: {
      cellClassName: "w-8",
    },
  },
];
