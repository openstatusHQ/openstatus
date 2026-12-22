"use client";

import { Plug } from "@openstatus/icons";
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
import { columns } from "@/components/data-table/alert-sources/columns";
import { CreateAlertSourceSheet } from "@/components/forms/alert-source/sheet";
import { DataTable } from "@/components/ui/data-table/data-table";
import { DataTableEmpty } from "@/components/ui/data-table/data-table-empty";
import { DataTablePaginationSimple } from "@/components/ui/data-table/data-table-pagination";
import { useTRPC } from "@/lib/trpc/client";

export function Client() {
  const trpc = useTRPC();
  const { data: sources = [] } = useQuery(trpc.alertSource.list.queryOptions());
  const { data: presets = [] } = useQuery(
    trpc.alertSource.listPresets.queryOptions(),
  );
  const kindLabel = new Map(presets.map((p) => [p.kind, p.label]));
  const rows = sources.map((source) => ({
    ...source,
    kindLabel: kindLabel.get(source.kind) ?? source.kind,
  }));

  return (
    <SectionGroup>
      <Section id="sources">
        <SectionHeaderRow>
          <SectionHeader>
            <SectionTitle>Sources</SectionTitle>
            <SectionDescription>
              Connect a tool such as Alertmanager, Grafana or Sentry to send its
              alerts here.
            </SectionDescription>
          </SectionHeader>
          <SectionHeaderActions>
            <CreateAlertSourceSheet>
              <CreateButton>Create source</CreateButton>
            </CreateAlertSourceSheet>
          </SectionHeaderActions>
        </SectionHeaderRow>
        <DataTable
          columns={columns}
          data={rows}
          paginationComponent={DataTablePaginationSimple}
          emptyState={
            <DataTableEmpty>
              <EmptyStateMedia>
                <Plug />
              </EmptyStateMedia>
              <EmptyStateTitle>No sources yet</EmptyStateTitle>
              <EmptyStateDescription>
                Create a source to get a URL your monitoring tool can send
                alerts to.
              </EmptyStateDescription>
              <EmptyStateActions>
                <CreateAlertSourceSheet>
                  <Button size="sm">Create source</Button>
                </CreateAlertSourceSheet>
              </EmptyStateActions>
            </DataTableEmpty>
          }
        />
      </Section>
    </SectionGroup>
  );
}
