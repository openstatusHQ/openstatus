"use client";

import type { RouterOutputs } from "@openstatus/api";
import type { PrivateLocation } from "@openstatus/db/src/schema";
import { Icon } from "@openstatus/ui/components/custom/icon";
import { Stack } from "@openstatus/ui/components/custom/stack";
import { Text } from "@openstatus/ui/components/custom/text";
import type { ColumnDef } from "@tanstack/react-table";

import { Pill } from "@/components/common/badge/pill";
import { HoverCardTimestamp } from "@/components/common/overlay/hover-card-timestamp";
import { TableCellDate } from "@/components/common/table-cell/date";
import { config, getMetadata } from "@/data/audit-logs.client";

type AuditLog = RouterOutputs["tinybird"]["auditLog"]["data"][number];

export function getColumns(
  privateLocations?: PrivateLocation[],
): ColumnDef<AuditLog>[] {
  const metadata = getMetadata(privateLocations);
  return [
    {
      id: "icon",
      accessorFn: (row) => row.action,
      header: "",
      enableSorting: false,
      enableHiding: false,
      cell: ({ row }) => {
        const value = row.getValue("action");
        const { icon, tone } = config[value as keyof typeof config];
        if (!icon) return null;
        return <Icon icon={icon} tone={tone} />;
      },
      meta: {
        headerClassName: "w-7",
      },
    },
    {
      accessorKey: "action",
      header: "Action",
      enableSorting: false,
      enableHiding: false,
      cell: ({ row }) => {
        const value = row.getValue("action");
        const { title } = config[value as keyof typeof config];
        if (!title) return null;
        return <Text as="div">{title}</Text>;
      },
    },
    {
      accessorKey: "metadata",
      header: "Information",
      enableSorting: false,
      enableHiding: false,
      cell: ({ row }) => {
        const value = row.getValue("metadata");
        if (!value) return null;
        return (
          <Stack direction="row" wrap gap="2">
            {Object.entries(value)
              .filter(([key, value]) =>
                metadata[key as keyof typeof metadata]?.visible(value),
              )
              .map(([key, value]) => {
                return (
                  <Pill
                    key={key}
                    label={metadata[key as keyof typeof metadata].key}
                    value={metadata[key as keyof typeof metadata]?.format(
                      value,
                    )}
                  />
                );
              })}
          </Stack>
        );
      },
    },
    {
      accessorKey: "timestamp",
      header: "Timestamp",
      enableSorting: false,
      enableHiding: false,
      cell: ({ row }) => {
        const value = row.getValue("timestamp");
        if (value instanceof Date) {
          return (
            <HoverCardTimestamp date={value}>
              <TableCellDate value={value} mono />
            </HoverCardTimestamp>
          );
        }
        const date = new Date(Number(value));
        if (Number.isNaN(date.getTime())) {
          return (
            <Text as="div" font="mono">
              {String(value)}
            </Text>
          );
        }

        return (
          <HoverCardTimestamp date={date}>
            <TableCellDate value={date} mono />
          </HoverCardTimestamp>
        );
      },
    },
  ];
}
