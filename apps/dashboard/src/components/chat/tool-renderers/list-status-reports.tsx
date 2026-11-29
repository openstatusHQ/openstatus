import type { AgentToolOutput } from "@openstatus/services/agent-tools";

import { EntityRef } from "@/components/common/entity-ref/entity-ref";
import { StatusReportStatus } from "@/components/common/status/status-report-status";
import { TableCellLink } from "@/components/common/table-cell/link";
import { TableCellNumber } from "@/components/common/table-cell/number";
import { TableCellText } from "@/components/common/table-cell/text";
import type { ResultTableData } from "@/components/common/table/result-table";
import { entityKinds } from "@/data/entity-refs.client";

type Output = AgentToolOutput<"list_status_reports">;

export function listStatusReportsTable(
  output: Output,
): ResultTableData<"title" | "status" | "page" | "id"> {
  const items = output?.items ?? [];
  return {
    empty: "No status reports.",
    columns: [
      { key: "title", header: "Title" },
      { key: "status", header: "Status" },
      { key: "page", header: "Page" },
      { key: "id", header: "ID" },
    ],
    rows: items.map((r) => ({
      id: r.id,
      cells: {
        title:
          r.pageId !== null ? (
            <TableCellLink
              href={entityKinds.statusReport.href({
                id: r.id,
                pageId: r.pageId,
              })}
              value={r.title}
            />
          ) : (
            <TableCellText value={r.title} />
          ),
        status: <StatusReportStatus status={r.status} />,
        page:
          r.pageId !== null ? (
            <EntityRef kind="page" id={r.pageId} />
          ) : (
            <TableCellText value={null} empty="No page" />
          ),
        id: <TableCellNumber value={r.id} />,
      },
    })),
  };
}
