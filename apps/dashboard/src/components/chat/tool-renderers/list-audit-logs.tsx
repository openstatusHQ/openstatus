import type { AgentToolOutput } from "@openstatus/services/agent-tools";
import { Text } from "@openstatus/ui/components/custom/text";

import { AuditActionBadge } from "@/components/common/badge/audit-action-badge";
import { EntityRef } from "@/components/common/entity-ref/entity-ref";
import { TableCellDate } from "@/components/common/table-cell/date";
import { TableCellText } from "@/components/common/table-cell/text";
import type { ResultTableData } from "@/components/common/table/result-table";
import { auditEntityKind, toEntityId } from "@/data/entity-refs.client";

type Output = AgentToolOutput<"list_audit_logs">;

function AuditLogEntity({ type, id }: { type: string; id: string }) {
  const kind = auditEntityKind(type);
  const entityId = toEntityId(id);
  return (
    <Text tone="muted" font="mono">
      {type}#
      {kind && entityId ? (
        <EntityRef kind={kind} id={entityId} tone="foreground" />
      ) : (
        id
      )}
    </Text>
  );
}

export function listAuditLogsTable(
  output: Output,
): ResultTableData<"action" | "entity" | "actor" | "createdAt"> {
  const items = output.items;
  return {
    empty: "No audit log entries.",
    columns: [
      { key: "action", header: "Action" },
      { key: "entity", header: "Entity" },
      { key: "actor", header: "Actor" },
      { key: "createdAt", header: "Timestamp" },
    ],
    rows: items.map((item) => ({
      id: item.id,
      cells: {
        action: <AuditActionBadge action={item.action} />,
        entity: <AuditLogEntity type={item.entityType} id={item.entityId} />,
        actor: <TableCellText value={item.actor} mono tone="muted" />,
        createdAt: <TableCellDate value={new Date(item.createdAt)} mono />,
      },
    })),
  };
}
