"use client";

import type { RouterOutputs } from "@openstatus/api";
import { Text } from "@openstatus/ui/components/custom/text";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@openstatus/ui/components/ui/tooltip";
import type { ColumnDef } from "@tanstack/react-table";
import NextLink from "next/link";

import { EventTypeBadges } from "@/components/common/badge/event-type-badges";
import { StatusBadge } from "@/components/common/status/badge";
import { TableCellDate } from "@/components/common/table-cell/date";
import { TableCellEmpty } from "@/components/common/table-cell/empty";
import { endpointStatus } from "@/data/webhooks.client";

import { DataTableRowActions } from "./data-table-row-actions";

type WebhookEndpoint = RouterOutputs["webhook"]["list"][number];

export const columns: ColumnDef<WebhookEndpoint>[] = [
  {
    accessorKey: "url",
    header: "Endpoint",
    meta: { cellClassName: "max-w-[260px]" },
    cell: ({ row }) => (
      <div className="flex min-w-0 flex-col">
        <NextLink
          href={`/developers/webhooks/${row.original.id}`}
          className="truncate font-mono font-medium hover:underline"
        >
          {row.original.url}
        </NextLink>
        {row.original.description ? (
          <Text tone="muted" size="xs" truncate>
            {row.original.description}
          </Text>
        ) : null}
      </div>
    ),
  },
  {
    accessorKey: "eventTypes",
    header: "Listening for",
    cell: ({ row }) => <EventTypeBadges types={row.original.eventTypes} />,
  },
  {
    accessorKey: "status",
    header: "Status",
    cell: ({ row }) => {
      const status = endpointStatus(row.original);
      const badge = (
        <StatusBadge variant={status.variant} dot>
          {status.label}
        </StatusBadge>
      );
      if (!status.hint) return badge;
      return (
        <TooltipProvider>
          <Tooltip>
            <TooltipTrigger asChild>{badge}</TooltipTrigger>
            <TooltipContent>{status.hint}</TooltipContent>
          </Tooltip>
        </TooltipProvider>
      );
    },
  },
  {
    accessorKey: "createdAt",
    header: "Created",
    cell: ({ row }) =>
      row.original.createdAt ? (
        <TableCellDate value={row.original.createdAt} formatStr="LLL dd, y" />
      ) : (
        <TableCellEmpty>-</TableCellEmpty>
      ),
  },
  {
    id: "actions",
    header: () => <Text srOnly>Actions</Text>,
    meta: { ghost: false },
    cell: ({ row }) => <DataTableRowActions row={row} />,
  },
];
