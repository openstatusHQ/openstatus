"use client";

import type { RouterOutputs } from "@openstatus/api";
import {
  ApiKey as KeyIcon,
  Email,
  Server as ServerIcon,
  Webhook as WebhookIcon,
} from "@openstatus/icons";
import { ModelContextProtocolIcon, SlackIcon } from "@openstatus/icons/brand";
import type { ColumnDef } from "@tanstack/react-table";
import type { ComponentType } from "react";

import {
  TableCellAction,
  TableCellActor,
  TableCellActorAvatar,
  TableCellActorIcon,
  TableCellActorName,
  TableCellActorVia,
} from "@/components/common/table-cell/actor";
import { TableCellDate } from "@/components/common/table-cell/date";
import { TableCellEmpty } from "@/components/common/table-cell/empty";

type AuditLog = RouterOutputs["auditLog"]["list"]["items"][number];

/**
 * djb2 — tiny deterministic string hash. Used to derive a stable avatar
 * seed from the user's email without shipping the email itself to
 * dicebear's URL. Not cryptographic (nothing about the avatar needs to
 * be secret), just non-leaking: the third-party service receives an
 * opaque slug, not a workspace member's address.
 */
function hashEmailSeed(email: string): string {
  let hash = 5381;
  for (let i = 0; i < email.length; i++) {
    hash = (hash * 33) ^ email.charCodeAt(i);
  }
  return (hash >>> 0).toString(36);
}

type Source = {
  icon: ComponentType<{ className?: string }>;
  label: string;
};

// Channel marker next to a resolved user; `actorType` is otherwise hidden.
const viaSource: Record<string, Source> = {
  slack: { icon: SlackIcon, label: "Slack" },
  apiKey: { icon: KeyIcon, label: "API key" },
  mcp: { icon: ModelContextProtocolIcon, label: "MCP server" },
  alertSource: { icon: WebhookIcon, label: "Alert source" },
};

const actorSource: Record<string, Source> = {
  ...viaSource,
  system: { icon: ServerIcon, label: "System" },
  subscriber: { icon: Email, label: "Subscriber" },
};

export const columns: ColumnDef<AuditLog>[] = [
  {
    accessorKey: "user",
    header: "Actor",
    enableSorting: false,
    enableHiding: false,
    cell: ({ row }) => {
      const user = row.original.user;
      const type = row.original.actorType;
      if (!user) {
        const source = actorSource[type];
        if (!source) return <TableCellEmpty>Unknown</TableCellEmpty>;
        return (
          <TableCellActor>
            <TableCellActorIcon icon={source.icon} />
            <TableCellActorName muted>{source.label}</TableCellActorName>
          </TableCellActor>
        );
      }
      const via = viaSource[type];
      const imgSrc =
        user.photoUrl ||
        // Seed with a hash of the email — dicebear logs request
        // URLs, so shipping raw emails as query params would
        // leak workspace member PII to a third party on every
        // audit-log render. Hashing keeps the avatar stable per
        // user without exposing the address.
        `https://api.dicebear.com/9.x/glass/svg?seed=${user.email ? hashEmailSeed(user.email) : user.id}`;
      return (
        <TableCellActor>
          <TableCellActorAvatar
            src={imgSrc}
            fallback={user?.name?.slice(0, 2)}
          />
          <TableCellActorName>
            {user.name ?? user.email ?? "—"}
          </TableCellActorName>
          {via && <TableCellActorVia icon={via.icon} label={via.label} />}
        </TableCellActor>
      );
    },
    meta: {
      cellClassName: "max-w-[200px] truncate max-w-auto",
    },
  },
  {
    accessorKey: "action",
    header: "Action",
    enableSorting: false,
    enableHiding: false,
    filterFn: (row, id, filterValue: string[]) => {
      if (!filterValue?.length) return true;
      return filterValue.includes(row.getValue(id) as string);
    },
    cell: ({ row }) => {
      const value = row.getValue("action") as string;
      return <TableCellAction value={value} />;
    },
  },
  {
    accessorKey: "actorType",
    header: "",
    cell: () => null,
    enableHiding: true,
    filterFn: (row, id, filterValue: string[]) => {
      if (!filterValue?.length) return true;
      return filterValue.includes(row.getValue(id) as string);
    },
  },
  {
    accessorKey: "entityType",
    header: "",
    cell: () => null,
    enableHiding: true,
    filterFn: (row, id, filterValue: string[]) => {
      if (!filterValue?.length) return true;
      return filterValue.includes(row.getValue(id) as string);
    },
  },
  {
    accessorKey: "createdAt",
    header: "Timestamp",
    enableSorting: false,
    enableHiding: false,
    cell: ({ row }) => {
      const value = row.getValue("createdAt");
      return <TableCellDate value={value} mono />;
    },
    meta: {
      headerClassName: "text-right",
      cellClassName: "text-right",
    },
  },
];
