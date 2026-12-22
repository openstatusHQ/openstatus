"use client";

import type { RouterOutputs } from "@openstatus/api";
import { detectWebhookFlavor } from "@openstatus/subscriptions/client";
import { Stack } from "@openstatus/ui/components/custom/stack";
import { Text } from "@openstatus/ui/components/custom/text";
import { Badge } from "@openstatus/ui/components/ui/badge";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@openstatus/ui/components/ui/tooltip";
import type { ColumnDef } from "@tanstack/react-table";

import { TableCellEmpty } from "@/components/common/table-cell/empty";
import { TableCellText } from "@/components/common/table-cell/text";
import { formatDate } from "@/lib/formatter";

import { DataTableRowActions } from "./data-table-row-actions";

type Subscriber = RouterOutputs["pageSubscriber"]["list"][number];

const FLAVOR_LABELS = {
  slack: "Slack",
  discord: "Discord",
  teams: "Microsoft Teams",
  generic: "Webhook",
} as const;

function detectFlavorBadge(url: string | null) {
  if (!url) return null;
  return FLAVOR_LABELS[detectWebhookFlavor(url)];
}

export const columns: ColumnDef<Subscriber>[] = [
  {
    id: "destination",
    // what the toolbar search matches: the name and the address behind it
    accessorFn: (row) =>
      [row.name, row.email, row.webhookUrl].filter(Boolean).join(" "),
    header: "Destination",
    enableSorting: false,
    enableHiding: false,
    cell: ({ row }) => {
      const sub = row.original;
      const raw = sub.channelType === "email" ? sub.email : sub.webhookUrl;
      const display = sub.name ?? raw ?? "";
      const flavor =
        sub.channelType === "webhook"
          ? detectFlavorBadge(sub.webhookUrl)
          : sub.channelType === "slack"
            ? "Slack"
            : null;

      return (
        <Stack direction="row" align="center" gap="2">
          {display ? <TableCellText value={display} clamp /> : null}
          {flavor ? <Badge variant="outline">{flavor}</Badge> : null}
        </Stack>
      );
    },
  },
  {
    id: "source",
    accessorFn: (row) => row.source,
    header: "Source",
    enableSorting: false,
    enableGlobalFilter: false,
    enableHiding: false,
    filterFn: (row, id, filterValue: string[]) => {
      if (!filterValue?.length) return true;
      return filterValue.includes(row.getValue(id) as string);
    },
    cell: ({ row }) => {
      const source = row.original.source;
      const label =
        source === "vendor"
          ? "Vendor"
          : source === "import"
            ? "Import"
            : "Self-signup";
      return <Badge variant="outline">{label}</Badge>;
    },
  },
  {
    id: "components",
    header: "Components",
    enableSorting: false,
    enableHiding: false,
    cell: ({ row }) => {
      const { components, isEntirePage } = row.original;
      if (isEntirePage) {
        return (
          <Text tone="muted" size="xs">
            Entire page
          </Text>
        );
      }
      return (
        <Tooltip>
          <TooltipTrigger asChild>
            <Text size="xs">
              {components.length}{" "}
              {components.length === 1 ? "component" : "components"}
            </Text>
          </TooltipTrigger>
          <TooltipContent>
            <Stack>
              {components.slice(0, 10).map((c) => (
                <Text key={c.id}>{c.name}</Text>
              ))}
              {components.length > 10 ? (
                <Text>+{components.length - 10} more</Text>
              ) : null}
            </Stack>
          </TooltipContent>
        </Tooltip>
      );
    },
  },
  {
    id: "status",
    accessorFn: (row) => {
      if (row.unsubscribedAt) return "unsubscribed";
      if (!row.acceptedAt) return "pending";
      return "active";
    },
    header: "Status",
    enableSorting: false,
    enableGlobalFilter: false,
    enableHiding: false,
    filterFn: (row, id, filterValue: string[]) => {
      if (!filterValue?.length) return true;
      return filterValue.includes(row.getValue(id) as string);
    },
    cell: ({ row }) => {
      const status = row.getValue("status") as string;
      if (status === "unsubscribed") {
        return <Badge variant="destructive">Unsubscribed</Badge>;
      }
      if (status === "pending") {
        return <Badge variant="outline">Pending</Badge>;
      }
      return <Badge variant="secondary">Active</Badge>;
    },
  },
  {
    accessorKey: "createdAt",
    header: "Created at",
    enableSorting: false,
    enableHiding: false,
    cell: ({ row }) => {
      const value = row.getValue("createdAt");
      if (value instanceof Date) return formatDate(value);
      if (!value) return <TableCellEmpty>Unknown</TableCellEmpty>;
      return value;
    },
    meta: {
      cellClassName: "font-mono",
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
