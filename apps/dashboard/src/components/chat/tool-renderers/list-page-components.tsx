import type { AgentToolOutput } from "@openstatus/services/agent-tools";

import { EntityRef } from "@/components/common/entity-ref/entity-ref";
import { TableCellLink } from "@/components/common/table-cell/link";
import { TableCellNumber } from "@/components/common/table-cell/number";
import { TableCellText } from "@/components/common/table-cell/text";
import type { ResultTableData } from "@/components/common/table/result-table";
import { entityKinds } from "@/data/entity-refs.client";

type Output = AgentToolOutput<"list_page_components">;

export function listPageComponentsTable(
  output: Output,
): ResultTableData<"name" | "type" | "page" | "monitor" | "group" | "id"> {
  const items = output?.items ?? [];
  return {
    empty: "No page components.",
    columns: [
      { key: "name", header: "Name" },
      { key: "type", header: "Type" },
      { key: "page", header: "Page" },
      { key: "monitor", header: "Monitor" },
      { key: "group", header: "Group" },
      { key: "id", header: "ID" },
    ],
    rows: items.map((c) => ({
      id: c.id,
      cells: {
        name: (
          <TableCellLink
            href={entityKinds.pageComponent.href(c)}
            value={c.name}
          />
        ),
        type: <TableCellText value={c.type} mono tone="muted" />,
        page: <EntityRef kind="page" id={c.pageId} />,
        monitor:
          c.monitorId !== null ? (
            <EntityRef kind="monitor" id={c.monitorId} />
          ) : (
            <TableCellText value={null} empty="No monitor" />
          ),
        group: <TableCellText value={c.groupName ?? null} empty="No group" />,
        id: <TableCellNumber value={c.id} />,
      },
    })),
  };
}
