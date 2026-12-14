import type {
  AgentToolInput,
  AgentToolOutput,
} from "@openstatus/services/agent-tools";

import { EventTypeBadges } from "@/components/common/badge/event-type-badges";
import { StatusBadge } from "@/components/common/status/badge";
import { TableCellDate } from "@/components/common/table-cell/date";
import { TableCellLink } from "@/components/common/table-cell/link";
import { TableCellNumber } from "@/components/common/table-cell/number";
import { TableCellText } from "@/components/common/table-cell/text";
import type { ChangeRow } from "@/components/common/table/changes-table";
import type { ResultTableData } from "@/components/common/table/result-table";
import {
  deliveryStatusVariant,
  deliveryTriggerLabel,
  endpointStatus,
} from "@/data/webhooks.client";

type Endpoint = AgentToolOutput<"list_webhook_endpoints">["items"][number];
type Delivery = AgentToolOutput<"replay_webhook_delivery">;

export function webhookEndpointHref(id: number) {
  return `/developers/webhooks/${id}`;
}

export function listWebhookEndpointsTable(
  output: AgentToolOutput<"list_webhook_endpoints">,
): ResultTableData<"host" | "eventTypes" | "status" | "id"> {
  const items = output?.items ?? [];
  return {
    empty: "No webhook endpoints.",
    columns: [
      { key: "host", header: "Endpoint" },
      { key: "eventTypes", header: "Listening for" },
      { key: "status", header: "Status" },
      { key: "id", header: "ID" },
    ],
    rows: items.map((endpoint) => ({
      id: endpoint.id,
      cells: {
        host: (
          <TableCellLink
            href={webhookEndpointHref(endpoint.id)}
            value={endpoint.host}
          />
        ),
        eventTypes: <EventTypeBadges types={endpoint.eventTypes} />,
        status: <EndpointStatusBadge endpoint={endpoint} />,
        id: <TableCellNumber value={endpoint.id} />,
      },
    })),
  };
}

export function listWebhookDeliveriesTable(
  output: AgentToolOutput<"list_webhook_deliveries">,
): ResultTableData<
  "eventType" | "trigger" | "status" | "http" | "attempts" | "createdAt" | "id"
> {
  const items = output?.items ?? [];
  return {
    empty: "No deliveries.",
    columns: [
      { key: "eventType", header: "Event" },
      { key: "trigger", header: "Trigger" },
      { key: "status", header: "Status" },
      { key: "http", header: "HTTP" },
      { key: "attempts", header: "Attempts" },
      { key: "createdAt", header: "Created" },
      { key: "id", header: "ID" },
    ],
    rows: items.map((delivery) => ({
      id: delivery.id,
      cells: {
        eventType: <TableCellText value={delivery.eventType} mono />,
        trigger: (
          <TableCellText
            value={deliveryTriggerLabel[delivery.trigger]}
            tone="muted"
          />
        ),
        status: <DeliveryStatusBadge status={delivery.status} />,
        http: <HttpStatus value={delivery.responseStatus} />,
        attempts: <TableCellNumber value={delivery.attempts} />,
        createdAt: <TableCellDate value={new Date(delivery.createdAt)} />,
        id: <TableCellNumber value={delivery.id} />,
      },
    })),
  };
}

export function createWebhookEndpointChanges(
  input: AgentToolInput<"create_webhook_endpoint">,
  result?: Endpoint,
): ChangeRow[] {
  return [
    ...(result ? [{ field: "endpointId", after: result.id }] : []),
    { field: "url", after: input.url },
    ...(input.description
      ? [{ field: "description", after: input.description }]
      : []),
    { field: "eventTypes", after: input.eventTypes },
  ];
}

export function updateWebhookEndpointChanges(
  input: AgentToolInput<"update_webhook_endpoint">,
): ChangeRow[] {
  const rows: ChangeRow[] = [{ field: "endpointId", after: input.endpointId }];
  if (input.url !== undefined) rows.push({ field: "url", after: input.url });
  if (input.description !== undefined) {
    rows.push({ field: "description", after: input.description });
  }
  if (input.eventTypes !== undefined) {
    rows.push({ field: "eventTypes", after: input.eventTypes });
  }
  if (input.status !== undefined) {
    rows.push({ field: "status", after: input.status });
  }
  return rows;
}

export function deliveryChanges(
  field: "endpointId" | "deliveryId",
  id: number,
  result?: Delivery,
): ChangeRow[] {
  return [
    { field, after: id },
    ...(result
      ? [
          {
            field: field === "deliveryId" ? "replayDeliveryId" : "deliveryId",
            after: result.id,
          },
          { field: "status", after: result.status },
        ]
      : []),
  ];
}

function EndpointStatusBadge({ endpoint }: { endpoint: Endpoint }) {
  const status = endpointStatus(endpoint);
  return (
    <StatusBadge variant={status.variant} dot>
      {status.label}
    </StatusBadge>
  );
}

function DeliveryStatusBadge({ status }: { status: Delivery["status"] }) {
  return (
    <StatusBadge variant={deliveryStatusVariant[status]}>{status}</StatusBadge>
  );
}

function HttpStatus({ value }: { value: number | null }) {
  return (
    <TableCellNumber
      value={value}
      variant={
        value === null
          ? "muted"
          : value >= 200 && value < 300
            ? "success"
            : "destructive"
      }
    />
  );
}
