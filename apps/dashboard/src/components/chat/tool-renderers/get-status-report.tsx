import type { AgentToolOutput } from "@openstatus/services/agent-tools";
import { Stack } from "@openstatus/ui/components/custom/stack";

import { EntityRef } from "@/components/common/entity-ref/entity-ref";
import { StatusReportStatus } from "@/components/common/status/status-report-status";
import { TableCellDate } from "@/components/common/table-cell/date";
import { TableCellLink } from "@/components/common/table-cell/link";
import { TableCellNumber } from "@/components/common/table-cell/number";
import { TableCellText } from "@/components/common/table-cell/text";
import type { DetailsTableData } from "@/components/common/table/details-table";
import { entityKinds } from "@/data/entity-refs.client";

export function getStatusReportDetails(
  output: AgentToolOutput<"get_status_report">,
): DetailsTableData {
  return {
    sections: [
      {
        rows: [
          { label: "ID", value: <TableCellNumber value={output.id} /> },
          {
            label: "Title",
            value:
              output.pageId !== null ? (
                <TableCellLink
                  href={entityKinds.statusReport.href({
                    id: output.id,
                    pageId: output.pageId,
                  })}
                  value={output.title}
                />
              ) : (
                <TableCellText value={output.title} />
              ),
          },
          {
            label: "Status",
            value: <StatusReportStatus status={output.status} />,
          },
          {
            label: "Page",
            value:
              output.pageId !== null ? (
                <EntityRef kind="page" id={output.pageId} />
              ) : (
                <TableCellText value={null} />
              ),
          },
        ],
      },
      {
        title: "Timeline",
        rows: output.updates.map((u) => ({
          label: `#${u.id}`,
          value: (
            <Stack gap="1">
              <Stack direction="row" align="center" gap="2">
                <StatusReportStatus status={u.status} />
                {u.date ? <TableCellDate value={new Date(u.date)} /> : null}
              </Stack>
              <TableCellText value={u.message} />
            </Stack>
          ),
        })),
      },
    ],
  };
}
