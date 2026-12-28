import type { AgentToolOutput } from "@openstatus/services/agent-tools";

import { TableCellBoolean } from "@/components/common/table-cell/boolean";
import { TableCellDate } from "@/components/common/table-cell/date";
import { TableCellNumber } from "@/components/common/table-cell/number";
import { TableCellText } from "@/components/common/table-cell/text";
import type { DetailsTableData } from "@/components/common/table/details-table";
import type { ResultTableData } from "@/components/common/table/result-table";

import { EventData } from "./webhook-parts";

type EventItem = AgentToolOutput<"get_event">;

export function listEventTypesTable(
  output: AgentToolOutput<"list_event_types">,
): ResultTableData<"type" | "description" | "subscribable"> {
  const items = output?.items ?? [];
  return {
    empty: "No event types.",
    columns: [
      { key: "type", header: "Type" },
      { key: "description", header: "Description" },
      { key: "subscribable", header: "Subscribable" },
    ],
    rows: items.map((item) => ({
      id: item.type,
      cells: {
        type: <TableCellText value={item.type} mono />,
        description: <TableCellText value={item.description} tone="muted" />,
        subscribable: <TableCellBoolean value={item.subscribable} />,
      },
    })),
  };
}

export function listEventsTable(
  output: AgentToolOutput<"list_events">,
): ResultTableData<"type" | "data" | "createdAt" | "id"> {
  const items = output?.items ?? [];
  return {
    empty: "No events.",
    columns: [
      { key: "type", header: "Type" },
      { key: "data", header: "About" },
      { key: "createdAt", header: "Recorded" },
      { key: "id", header: "ID" },
    ],
    rows: items.map((event) => ({
      id: event.id,
      cells: {
        type: <TableCellText value={event.type} mono />,
        data: <EventData data={event.data} />,
        createdAt: <TableCellDate value={new Date(event.createdAt)} />,
        id: <TableCellNumber value={event.id} />,
      },
    })),
  };
}

export function getEventDetails(output: EventItem): DetailsTableData {
  return {
    sections: [
      {
        title: "Event",
        rows: [
          { label: "ID", value: <TableCellNumber value={output.id} /> },
          { label: "Type", value: <TableCellText value={output.type} mono /> },
          { label: "About", value: <EventData data={output.data} /> },
          {
            label: "Recorded",
            value: <TableCellDate value={new Date(output.createdAt)} />,
          },
        ],
      },
    ],
  };
}
