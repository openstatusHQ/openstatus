"use client";

import type { RouterOutputs } from "@openstatus/api";
import { Stack } from "@openstatus/ui/components/custom/stack";
import type { Row } from "@tanstack/react-table";

import { WebhookEndpointActions } from "@/components/dropdowns/webhook-endpoint-actions";

type WebhookEndpoint = RouterOutputs["webhookEndpoint"]["list"][number];

export function DataTableRowActions({ row }: { row: Row<WebhookEndpoint> }) {
  return (
    <Stack direction="row" justify="end">
      <WebhookEndpointActions endpoint={row.original} />
    </Stack>
  );
}
