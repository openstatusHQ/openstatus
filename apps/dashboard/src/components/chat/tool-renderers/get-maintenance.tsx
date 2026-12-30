import type { AgentToolOutput } from "@openstatus/services/agent-tools";
import { Stack } from "@openstatus/ui/components/custom/stack";

import {
  EntityRef,
  EntityRefList,
} from "@/components/common/entity-ref/entity-ref";
import { TableCellDate } from "@/components/common/table-cell/date";
import { TableCellLink } from "@/components/common/table-cell/link";
import { TableCellNumber } from "@/components/common/table-cell/number";
import { TableCellText } from "@/components/common/table-cell/text";
import type { DetailsTableData } from "@/components/common/table/details-table";
import { entityKinds } from "@/data/entity-refs.client";

export function getMaintenanceDetails(
  output: AgentToolOutput<"get_maintenance">,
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
                  href={entityKinds.maintenance.href({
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
            label: "Page",
            value:
              output.pageId !== null ? (
                <EntityRef kind="page" id={output.pageId} />
              ) : (
                <TableCellText value={null} />
              ),
          },
          {
            label: "From",
            value: <TableCellDate value={new Date(output.from)} />,
          },
          { label: "To", value: <TableCellDate value={new Date(output.to)} /> },
          {
            label: "Components",
            value: output.pageComponentIds.length ? (
              <EntityRefList
                kind="pageComponent"
                refs={output.pageComponentIds}
              />
            ) : (
              <TableCellText value={null} empty="None" />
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
              <TableCellDate value={new Date(u.date)} />
              <TableCellText value={u.message} />
            </Stack>
          ),
        })),
      },
    ],
  };
}
