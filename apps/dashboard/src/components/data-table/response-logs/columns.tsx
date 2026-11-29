"use client";

import type { PrivateLocation } from "@openstatus/db/src/schema";
import { Clock, ApiTrigger } from "@openstatus/icons";
import { Icon } from "@openstatus/ui/components/custom/icon";
import { Text } from "@openstatus/ui/components/custom/text";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@openstatus/ui/components/ui/tooltip";
import type { ColumnDef } from "@tanstack/react-table";

import { HoverCardTimestamp } from "@/components/common/overlay/hover-card-timestamp";
import { HoverCardTiming } from "@/components/common/overlay/hover-card-timing";
import { StatusSquare } from "@/components/common/status/status-square";
import { TableCellDate } from "@/components/common/table-cell/date";
import { TableCellEmpty } from "@/components/common/table-cell/empty";
import { TableCellNumber } from "@/components/common/table-cell/number";
import { TableCellRegion } from "@/components/common/table-cell/region";
import { getStatusCodeVariant } from "@/data/status-codes";

import type { ResponseLog } from "./data-table-basics";

// export const columns: ColumnDef<ResponseLog>[] =
export function getColumns(
  privateLocations: PrivateLocation[],
): ColumnDef<ResponseLog>[] {
  return [
    {
      accessorKey: "requestStatus",
      header: "",
      enableSorting: false,
      enableHiding: false,
      cell: ({ row }) => {
        const value = row.getValue("requestStatus");
        if (value === "error" || value === "degraded" || value === "success") {
          return <StatusSquare status={value} />;
        }
        return <TableCellEmpty>Unknown</TableCellEmpty>;
      },
    },
    {
      accessorKey: "timestamp",
      header: "Timestamp",
      enableSorting: false,
      enableHiding: false,
      cell: ({ row }) => {
        const value = new Date(row.getValue("timestamp"));
        return (
          <HoverCardTimestamp date={value}>
            <TableCellDate value={value} tone="foreground" mono />
          </HoverCardTimestamp>
        );
      },
    },
    {
      accessorKey: "statusCode",
      header: "Status",
      enableSorting: false,
      enableHiding: false,
      cell: ({ row }) => {
        const log = row.original;
        if (log.type === "http") {
          const value = log.statusCode;
          return (
            <TableCellNumber
              value={value}
              variant={getStatusCodeVariant(value)}
            />
          );
        }
        return <TableCellEmpty>No status</TableCellEmpty>;
      },
    },
    {
      accessorKey: "latency",
      header: "Latency",
      enableSorting: false,
      enableHiding: false,
      cell: ({ row }) => {
        return <TableCellNumber value={row.getValue("latency")} unit="ms" />;
      },
    },
    {
      accessorKey: "region",
      header: "Region",
      cell: ({ row }) => (
        <TableCellRegion
          value={row.getValue("region")}
          privateLocations={privateLocations}
        />
      ),
      enableSorting: false,
      enableHiding: false,
      filterFn: "arrIncludesSome",
      meta: {
        cellClassName: "text-muted-foreground font-mono",
      },
    },
    {
      accessorKey: "timing",
      header: "Timing",
      cell: ({ row }) => {
        const log = row.original;
        if (log.type === "http" && log.timing) {
          return <HoverCardTiming timing={log.timing} latency={log.latency} />;
        }
        return <TableCellEmpty>No timing</TableCellEmpty>;
      },
      enableSorting: false,
      enableHiding: false,
    },
    {
      accessorKey: "trigger",
      header: "Trigger",
      cell: ({ row }) => {
        const value = row.getValue("trigger");
        if (value === "cron" || value === "api") {
          const Glyph = value === "cron" ? Clock : ApiTrigger;
          const label = value === "cron" ? "Scheduled" : "API";
          return (
            <TooltipProvider>
              <Tooltip>
                <TooltipTrigger>
                  <Icon icon={Glyph} size="3" tone="muted" />
                </TooltipTrigger>
                <TooltipContent side="right">
                  <Text as="p">{label}</Text>
                </TooltipContent>
              </Tooltip>
            </TooltipProvider>
          );
        }
        return <TableCellEmpty>Unknown</TableCellEmpty>;
      },
      enableSorting: false,
      enableHiding: false,
      meta: {
        cellClassName: "font-mono",
        headerClassName: "sr-only",
      },
    },
  ];
}
