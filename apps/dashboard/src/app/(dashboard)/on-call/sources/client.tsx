"use client";

import { normalizeEscalationPath } from "@openstatus/escalation";
import { Notification, Plug } from "@openstatus/icons";
import { Button } from "@openstatus/ui/components/ui/button";
import { useQuery } from "@tanstack/react-query";

import { CreateButton } from "@/components/common/button/create";
import { EventList } from "@/components/content/detail/event-list";
import {
  EmptyStateActions,
  EmptyStateContainer,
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
import { AlertRow } from "@/components/on-call/alert-row";
import { DataTable } from "@/components/ui/data-table/data-table";
import { DataTableEmpty } from "@/components/ui/data-table/data-table-empty";
import { DataTablePaginationSimple } from "@/components/ui/data-table/data-table-pagination";
import { startedBy } from "@/lib/escalation-path/text";
import { useTRPC } from "@/lib/trpc/client";

export function Client() {
  const trpc = useTRPC();
  const { data: sources = [] } = useQuery(trpc.alertSource.list.queryOptions());
  const { data: presets = [] } = useQuery(
    trpc.alertSource.listPresets.queryOptions(),
  );
  const kindLabel = new Map(presets.map((p) => [p.kind, p.label]));
  // a source matters through the paths it starts
  const { data: paths = [] } = useQuery(
    trpc.escalationPath.list.queryOptions(),
  );
  // only the enabled ones: a disabled path starts on nothing
  const drafts = paths
    .filter((path) => path.enabled)
    .map((path) => ({
      name: path.name,
      definition: normalizeEscalationPath(path.definition),
    }));
  const rows = sources.map((source) => ({
    ...source,
    kindLabel: kindLabel.get(source.kind) ?? source.kind,
    starts: startedBy(source.id, drafts).map((path) => path.name),
  }));

  const { data: alerts = [] } = useQuery(
    trpc.alertSource.listAlerts.queryOptions(),
  );
  const sourceName = new Map(sources.map((s) => [s.id, s.name]));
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
      {/* only once there is a source: before that the list above says what to do */}
      {sources.length > 0 ? (
        <Section id="recent-alerts">
          <SectionHeader>
            <SectionTitle>Recent alerts</SectionTitle>
            <SectionDescription>
              The latest alerts your sources opened, the one seen last first.
            </SectionDescription>
          </SectionHeader>
          {alerts.length === 0 ? (
            <EmptyStateContainer>
              <EmptyStateMedia>
                <Notification />
              </EmptyStateMedia>
              <EmptyStateTitle>No alerts yet</EmptyStateTitle>
              <EmptyStateDescription>
                An alert shows up here once a source receives one. Open a source
                to copy its URL and send a test.
              </EmptyStateDescription>
            </EmptyStateContainer>
          ) : (
            <EventList>
              {alerts.map((alert) => (
                <AlertRow
                  key={alert.id}
                  alert={alert}
                  sourceName={sourceName.get(alert.sourceId)}
                />
              ))}
            </EventList>
          )}
        </Section>
      ) : null}
    </SectionGroup>
  );
}
