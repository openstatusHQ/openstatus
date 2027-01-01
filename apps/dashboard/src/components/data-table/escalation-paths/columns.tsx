"use client";

import type { RouterOutputs } from "@openstatus/api";
import { Text } from "@openstatus/ui/components/custom/text";
import type { ColumnDef } from "@tanstack/react-table";

import { StatusBadge } from "@/components/common/status/badge";
import { TableCellDate } from "@/components/common/table-cell/date";
import { TableCellLink } from "@/components/common/table-cell/link";
import { TableCellText } from "@/components/common/table-cell/text";

import { DataTableRowActions } from "./data-table-row-actions";

export type EscalationPathRow = NonNullable<
  RouterOutputs["escalationPath"]["list"]
>[number] & {
  /** What starts it: "Any source", a source's name, "Not started by alerts". */
  startsOn: string;
  /** Its first steps in a few words. */
  summary: string;
};

export const columns: ColumnDef<EscalationPathRow>[] = [
  {
    accessorKey: "name",
    header: "Name",
    meta: { cellClassName: "max-w-[260px]" },
    cell: ({ row }) => (
      <TableCellLink
        href={`/on-call/escalation-paths/${row.original.id}`}
        value={row.original.name}
      />
    ),
  },
  {
    accessorKey: "enabled",
    header: "Status",
    cell: ({ row }) =>
      row.original.enabled ? (
        <StatusBadge variant="success" dot>
          Enabled
        </StatusBadge>
      ) : (
        <StatusBadge variant="default" dot>
          Disabled
        </StatusBadge>
      ),
  },
  {
    id: "startsOn",
    header: "Starts on",
    cell: ({ row }) => <TableCellText value={row.original.startsOn} clamp />,
  },
  {
    id: "steps",
    header: "Steps",
    // the widest column: the summary is what tells two paths apart
    meta: { cellClassName: "max-w-[480px] truncate" },
    cell: ({ row }) => (
      <TableCellText
        value={row.original.summary}
        title={row.original.summary}
        tone="muted"
      />
    ),
  },
  {
    accessorKey: "updatedAt",
    header: "Last changed",
    meta: { headerClassName: "text-right", cellClassName: "text-right" },
    cell: ({ row }) => (
      <TableCellDate value={row.original.updatedAt} relative mono />
    ),
  },
  {
    id: "actions",
    header: () => <Text srOnly>Actions</Text>,
    meta: { ghost: false },
    cell: ({ row }) => <DataTableRowActions row={row} />,
  },
];
