import type { AgentToolOutput } from "@openstatus/services/agent-tools";

import { TableCellBoolean } from "@/components/common/table-cell/boolean";
import { TableCellLink } from "@/components/common/table-cell/link";
import { TableCellNumber } from "@/components/common/table-cell/number";
import { TableCellText } from "@/components/common/table-cell/text";
import type { ResultTableData } from "@/components/common/table/result-table";
import { entityKinds } from "@/data/entity-refs.client";

type Output = AgentToolOutput<"list_monitors">;

export function listMonitorsTable(
  output: Output,
): ResultTableData<
  "name" | "jobType" | "periodicity" | "regions" | "active" | "id"
> {
  const items = output?.items ?? [];
  return {
    empty: "No monitors.",
    columns: [
      { key: "name", header: "Name" },
      { key: "jobType", header: "Type" },
      { key: "periodicity", header: "Periodicity" },
      { key: "regions", header: "Regions" },
      { key: "active", header: "Active" },
      { key: "id", header: "ID" },
    ],
    rows: items.map((m) => ({
      id: m.id,
      cells: {
        name: (
          <TableCellLink href={entityKinds.monitor.href(m)} value={m.name} />
        ),
        jobType: (
          <TableCellText value={m.jobType.toUpperCase()} mono tone="muted" />
        ),
        periodicity: <TableCellText value={m.periodicity} mono tone="muted" />,
        regions: (
          <TableCellText
            value={m.regions.join(", ") || "—"}
            mono
            tone="muted"
          />
        ),
        active: <TableCellBoolean value={m.active} />,
        id: <TableCellNumber value={m.id} />,
      },
    })),
  };
}
