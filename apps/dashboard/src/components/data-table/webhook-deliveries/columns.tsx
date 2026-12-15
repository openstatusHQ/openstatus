"use client";

import type { RouterOutputs } from "@openstatus/api";
import type { ColumnDef } from "@tanstack/react-table";

import { StatusBadge } from "@/components/common/status/badge";
import { TableCellDate } from "@/components/common/table-cell/date";
import { TableCellNumber } from "@/components/common/table-cell/number";
import { TableCellText } from "@/components/common/table-cell/text";
import {
  deliveryStatusVariant,
  deliveryTriggerLabel,
  httpStatusVariant,
} from "@/data/webhooks.client";

type Delivery =
  RouterOutputs["webhookEndpoint"]["listDeliveries"]["data"][number];

export const columns: ColumnDef<Delivery>[] = [
  {
    accessorKey: "eventType",
    header: "Event",
    cell: ({ row }) => <TableCellText value={row.original.eventType} mono />,
  },
  {
    accessorKey: "trigger",
    header: "Trigger",
    meta: { cellClassName: "text-muted-foreground" },
    cell: ({ row }) => deliveryTriggerLabel[row.original.trigger],
  },
  {
    accessorKey: "status",
    header: "Status",
    cell: ({ row }) => (
      <StatusBadge variant={deliveryStatusVariant[row.original.status]}>
        {row.original.status}
      </StatusBadge>
    ),
  },
  {
    accessorKey: "responseStatus",
    header: "Response",
    cell: ({ row }) => (
      <TableCellNumber
        value={row.original.responseStatus}
        variant={httpStatusVariant(row.original.responseStatus)}
      />
    ),
  },
  {
    accessorKey: "attempts",
    header: "Attempts",
    cell: ({ row }) => <TableCellNumber value={row.original.attempts} />,
  },
  {
    accessorKey: "createdAt",
    header: "Created",
    meta: { headerClassName: "text-right", cellClassName: "text-right" },
    cell: ({ row }) => (
      <TableCellDate value={row.original.createdAt} relative mono />
    ),
  },
];
