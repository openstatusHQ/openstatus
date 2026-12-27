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

import { EventTypeBadges } from "@/components/common/badge/event-type-badges";
import { StatusBadge } from "@/components/common/status/badge";
import { TableCellDate } from "@/components/common/table-cell/date";
import { TableCellEmpty } from "@/components/common/table-cell/empty";
import { TableCellLink } from "@/components/common/table-cell/link";
import { endpointStatus } from "@/data/webhooks.client";

import { DataTableRowActions } from "./data-table-row-actions";

type WebhookEndpoint = RouterOutputs["webhookEndpoint"]["list"][number];

export const columns: ColumnDef<WebhookEndpoint>[] = [
  {
    accessorKey: "url",
    header: "Endpoint",
    meta: { cellClassName: "max-w-[260px]" },
    cell: ({ row }) => (
      <TableCellLink
        href={`/developers/webhooks/${row.original.id}`}
        // the description is the name; without one the URL stands alone
        value={row.original.description || row.original.url}
        description={row.original.description ? row.original.url : null}
      />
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
