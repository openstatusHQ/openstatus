import type { AgentToolOutput } from "@openstatus/services/agent-tools";

import { TableCellLink } from "@/components/common/table-cell/link";
import { TableCellText } from "@/components/common/table-cell/text";
import type { ResultTableData } from "@/components/common/table/result-table";

type Output = AgentToolOutput<"search_content">;

export function searchContentTable(
  output: Output,
): ResultTableData<"title" | "type" | "snippet"> {
  const results = output?.results ?? [];
  return {
    empty: output?.error ?? "No results.",
    columns: [
      { key: "title", header: "Title" },
      { key: "type", header: "Type" },
      { key: "snippet", header: "Snippet" },
    ],
    rows: results.map((r) => ({
      id: r.path,
      cells: {
        title: <TableCellLink href={r.url} value={r.title} />,
        type: <TableCellText value={r.type} tone="muted" />,
        snippet: <TableCellText value={r.snippet} tone="muted" />,
      },
    })),
  };
}
