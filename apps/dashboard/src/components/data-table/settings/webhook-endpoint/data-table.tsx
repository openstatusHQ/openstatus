import type { RouterOutputs } from "@openstatus/api";
import { Webhook } from "@openstatus/icons";

import {
  EmptyStateDescription,
  EmptyStateMedia,
  EmptyStateTitle,
} from "@/components/content/layout/empty-state";
import { DataTable as DataTableBase } from "@/components/ui/data-table/data-table";
import { DataTableEmpty } from "@/components/ui/data-table/data-table-empty";
import { DataTablePaginationSimple } from "@/components/ui/data-table/data-table-pagination";

import { columns } from "./columns";

type WebhookEndpoint = RouterOutputs["webhookEndpoint"]["list"][number];

export function DataTable({ endpoints }: { endpoints: WebhookEndpoint[] }) {
  return (
    <DataTableBase
      columns={columns}
      data={endpoints}
      paginationComponent={DataTablePaginationSimple}
      emptyState={
        <DataTableEmpty>
          <EmptyStateMedia>
            <Webhook />
          </EmptyStateMedia>
          <EmptyStateTitle>No webhook endpoints yet</EmptyStateTitle>
          <EmptyStateDescription>
            Create an endpoint to get a signed request whenever a status report,
            incident, monitor or another resource changes.
          </EmptyStateDescription>
        </DataTableEmpty>
      }
    />
  );
}
