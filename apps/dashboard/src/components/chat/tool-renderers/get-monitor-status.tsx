import type { AgentToolOutput } from "@openstatus/services/agent-tools";
import { Text, type TextProps } from "@openstatus/ui/components/custom/text";

import { TableCellRegion } from "@/components/common/table-cell/region";
import type { ResultTableData } from "@/components/common/table/result-table";

type Output = AgentToolOutput<"get_monitor_status">;

const statusTone: Record<
  Output["regions"][number]["status"],
  NonNullable<TextProps["tone"]>
> = {
  active: "success",
  degraded: "warning",
  error: "destructive",
};

export function getMonitorStatusTable(
  output: Output,
): ResultTableData<"region" | "status"> {
  return {
    empty: "No regions reporting yet.",
    columns: [
      { key: "region", header: "Region" },
      { key: "status", header: "Status" },
    ],
    rows: output.regions.map((r) => ({
      id: r.region,
      cells: {
        region: <TableCellRegion value={r.region} mono />,
        status: (
          <Text as="div" font="mono" tone={statusTone[r.status]}>
            {r.status}
          </Text>
        ),
      },
    })),
  };
}
