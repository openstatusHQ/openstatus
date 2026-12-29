"use client";

import { ApiTrigger } from "@openstatus/icons";
import { Button } from "@openstatus/ui/components/ui/button";
import { useQuery } from "@tanstack/react-query";

import { CreateButton } from "@/components/common/button/create";
import {
  EmptyStateActions,
  EmptyStateDescription,
  EmptyStateMedia,
  EmptyStateTitle,
} from "@/components/content/layout/empty-state";
import {
  Section,
  SectionDescription,
  SectionGroup,
  SectionHeader,
  SectionHeaderActions,
  SectionHeaderRow,
  SectionTitle,
} from "@/components/content/layout/section";
import { columns } from "@/components/data-table/escalation-paths/columns";
import { CreateEscalationPathSheet } from "@/components/forms/escalation-path/sheet";
import { DataTable } from "@/components/ui/data-table/data-table";
import { DataTableEmpty } from "@/components/ui/data-table/data-table-empty";
import { DataTablePaginationSimple } from "@/components/ui/data-table/data-table-pagination";
import { useTRPC } from "@/lib/trpc/client";

export function Client() {
  const trpc = useTRPC();
  const { data: paths = [] } = useQuery(
    trpc.escalationPath.list.queryOptions(),
  );

  return (
    <SectionGroup>
      <Section id="escalation-paths">
        <SectionHeaderRow>
          <SectionHeader>
            <SectionTitle>Escalation paths</SectionTitle>
            <SectionDescription>
              Who is notified about an alert, and who is next when nobody
              acknowledges.
            </SectionDescription>
          </SectionHeader>
          <SectionHeaderActions>
            <CreateEscalationPathSheet>
              <CreateButton>Create path</CreateButton>
            </CreateEscalationPathSheet>
          </SectionHeaderActions>
        </SectionHeaderRow>
        <DataTable
          columns={columns}
          data={paths}
          paginationComponent={DataTablePaginationSimple}
          emptyState={
            <DataTableEmpty>
              <EmptyStateMedia>
                <ApiTrigger />
              </EmptyStateMedia>
              <EmptyStateTitle>No escalation paths yet</EmptyStateTitle>
              <EmptyStateDescription>
                Create a path to notify a channel, wait for an acknowledgement
                and move on to the next one.
              </EmptyStateDescription>
              <EmptyStateActions>
                <CreateEscalationPathSheet>
                  <Button size="sm">Create path</Button>
                </CreateEscalationPathSheet>
              </EmptyStateActions>
            </DataTableEmpty>
          }
        />
      </Section>
    </SectionGroup>
  );
}
