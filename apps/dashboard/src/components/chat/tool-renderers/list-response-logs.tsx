import type { AgentToolOutput } from "@openstatus/services/agent-tools";

import { HoverCardTiming } from "@/components/common/overlay/hover-card-timing";
import { StatusSquare } from "@/components/common/status/status-square";
import { TableCellDate } from "@/components/common/table-cell/date";
import { TableCellEmpty } from "@/components/common/table-cell/empty";
import { TableCellNumber } from "@/components/common/table-cell/number";
import { TableCellRegion } from "@/components/common/table-cell/region";
import { TableCellText } from "@/components/common/table-cell/text";
import type { ResultTableData } from "@/components/common/table/result-table";
import { getStatusCodeVariant } from "@/data/status-codes";

type Output = AgentToolOutput<"list_response_logs">;
export function listResponseLogsTable(
  output: Output,
): ResultTableData<
  "indicator" | "timestamp" | "region" | "status" | "latency" | "timing" | "id"
> {
  const logs = output?.logs ?? [];
  return {
    empty: "No response logs in this window.",
    columns: [
      { key: "indicator", header: "" },
      { key: "timestamp", header: "Timestamp" },
      { key: "region", header: "Region" },
      { key: "status", header: "Status" },
      { key: "latency", header: "Latency" },
      { key: "timing", header: "Timing" },
      { key: "id", header: "ID" },
    ],
    rows: logs.map((log, idx) => ({
      id: log.id ?? `row-${idx}`,
      cells: {
        indicator: log.requestStatus ? (
          <StatusSquare status={log.requestStatus} />
        ) : (
          <TableCellEmpty>Unknown</TableCellEmpty>
        ),
        timestamp: (
          <TableCellDate
            value={new Date(log.timestamp)}
            tone="foreground"
            mono
          />
        ),
        region: <TableCellRegion value={log.region} mono />,
        status:
          log.statusCode != null ? (
            <TableCellNumber
              value={log.statusCode}
              variant={getStatusCodeVariant(log.statusCode)}
            />
          ) : (
            <TableCellEmpty>No status</TableCellEmpty>
          ),
        latency: <TableCellNumber value={log.latency} unit="ms" />,
        timing: log.timing ? (
          <HoverCardTiming timing={log.timing} latency={log.latency} />
        ) : (
          <TableCellEmpty>No timing</TableCellEmpty>
        ),
        id: <TableCellText value={log.id} empty="No ID" mono tone="muted" />,
      },
    })),
  };
}
