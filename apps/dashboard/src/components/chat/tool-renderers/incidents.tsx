import type {
  AgentToolInput,
  AgentToolOutput,
  ApprovalBefore,
} from "@openstatus/services/agent-tools";

import { EntityRef } from "@/components/common/entity-ref/entity-ref";
import { TableCellDate } from "@/components/common/table-cell/date";
import { TableCellLink } from "@/components/common/table-cell/link";
import { TableCellNumber } from "@/components/common/table-cell/number";
import { TableCellText } from "@/components/common/table-cell/text";
import type { ChangeRow } from "@/components/common/table/changes-table";
import type { DetailsTableData } from "@/components/common/table/details-table";
import type { ResultTableData } from "@/components/common/table/result-table";
import {
  IncidentSeverityBadge,
  IncidentStatusBadge,
} from "@/components/incidents/incident-badge";
import { entityKinds } from "@/data/entity-refs.client";

import { fieldChanges, idRow } from "./before-diff";

export function listIncidentsTable(
  output: AgentToolOutput<"list_incidents">,
): ResultTableData<"title" | "severity" | "status" | "id"> {
  const items = output?.items ?? [];
  return {
    empty: "No incidents.",
    columns: [
      { key: "title", header: "Title" },
      { key: "severity", header: "Severity" },
      { key: "status", header: "Status" },
      { key: "id", header: "ID" },
    ],
    rows: items.map((i) => ({
      id: i.id,
      cells: {
        title: (
          <TableCellLink
            href={entityKinds.incident.href({ id: i.id })}
            value={i.title}
          />
        ),
        severity: <IncidentSeverityBadge severity={i.severity} />,
        status: <IncidentStatusBadge status={i.status} closed={i.closed} />,
        id: <TableCellNumber value={i.id} />,
      },
    })),
  };
}

export function getIncidentDetails(
  output: AgentToolOutput<"get_incident">,
): DetailsTableData {
  return {
    sections: [
      {
        rows: [
          { label: "ID", value: <TableCellNumber value={output.id} /> },
          {
            label: "Title",
            value: (
              <TableCellLink
                href={entityKinds.incident.href({ id: output.id })}
                value={output.title}
              />
            ),
          },
          {
            label: "Severity",
            value: <IncidentSeverityBadge severity={output.severity} />,
          },
          {
            label: "Status",
            value: (
              <IncidentStatusBadge
                status={output.status}
                closed={output.closed}
              />
            ),
          },
          {
            label: "Commander",
            value: (
              <TableCellText
                value={output.commander?.name ?? null}
                empty="Unassigned"
              />
            ),
          },
          {
            label: "Summary",
            value: <TableCellText value={output.summary} />,
          },
          {
            label: "Started",
            value: <TableCellDate value={new Date(output.startedAt)} />,
          },
          {
            label: "Status report",
            value: output.statusReport ? (
              <EntityRef kind="statusReport" id={output.statusReport.id}>
                {output.statusReport.title}
              </EntityRef>
            ) : (
              <TableCellText value={null} />
            ),
          },
        ],
      },
      {
        title: "Timeline",
        rows: output.events.slice(0, 10).map((e) => ({
          label: e.type.replaceAll("_", " "),
          value: <TableCellText value={e.message} />,
        })),
      },
    ],
  };
}

export function declareIncidentChanges(
  input: AgentToolInput<"declare_incident">,
  result?: { id: number },
): ChangeRow[] {
  const changes: ChangeRow[] = [];
  if (result) changes.push({ field: "id", after: result.id });
  changes.push(
    { field: "title", after: input.title },
    { field: "severity", after: input.severity },
  );
  if (input.summary) changes.push({ field: "summary", after: input.summary });
  if (input.commanderId !== undefined) {
    changes.push({ field: "commanderId", after: input.commanderId });
  }
  if (input.startedAt) {
    changes.push({ field: "startedAt", after: input.startedAt });
  }
  if (input.statusReportId !== undefined) {
    changes.push({ field: "statusReportId", after: input.statusReportId });
  }
  return changes;
}

export function updateIncidentChanges(
  input: AgentToolInput<"update_incident">,
  before?: ApprovalBefore,
): ChangeRow[] {
  return [
    ...idRow("id", input.id, before),
    ...fieldChanges(
      input,
      ["title", "severity", "summary", "commanderId", "startedAt"],
      before,
    ),
  ];
}

export function resolveIncidentChanges(
  input: AgentToolInput<"resolve_incident">,
): ChangeRow[] {
  const changes: ChangeRow[] = [
    { field: "incidentId", after: input.id },
    { field: "status", after: "resolved" },
  ];
  if (input.note) changes.push({ field: "note", after: input.note });
  return changes;
}
