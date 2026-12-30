"use client";

import { normalizeEscalationPath } from "@openstatus/escalation";
import { ApiTrigger } from "@openstatus/icons";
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
import { columns } from "@/components/data-table/escalation-paths/columns";
import { CreateEscalationPathSheet } from "@/components/forms/escalation-path/sheet";
import { EscalationRunRow } from "@/components/on-call/escalation-run-row";
import { DataTable } from "@/components/ui/data-table/data-table";
import { DataTableEmpty } from "@/components/ui/data-table/data-table-empty";
import { DataTablePaginationSimple } from "@/components/ui/data-table/data-table-pagination";
import { pathSummary, triggerText } from "@/lib/escalation-path/text";
import { useTRPC } from "@/lib/trpc/client";

export function Client() {
  const trpc = useTRPC();
  const { data: paths = [] } = useQuery(
    trpc.escalationPath.list.queryOptions(),
  );
  // the names a row needs to say what starts the path and whom it notifies
  const { data: sources = [] } = useQuery(trpc.alertSource.list.queryOptions());
  const { data: channels = [] } = useQuery(
    trpc.notification.list.queryOptions(),
  );
  const sourceName = new Map(sources.map((s) => [s.id, s.name]));
  const channelName = new Map(channels.map((c) => [c.id, c.name]));
  const rows = paths.map((path) => {
    const draft = normalizeEscalationPath(path.definition);
    return {
      ...path,
      startsOn: triggerText(
        draft,
        (id) => sourceName.get(id) ?? "a deleted source",
      ),
      summary: pathSummary(
        draft,
        (id) => channelName.get(id) ?? "a deleted channel",
      ),
    };
  });

  const { data: runs = [] } = useQuery(
    trpc.escalationPath.listRuns.queryOptions({ limit: 20 }),
  );
  const pathName = new Map(paths.map((p) => [p.id, p.name]));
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
          data={rows}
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
      {paths.length > 0 ? (
        <Section id="recent-runs">
          <SectionHeader>
            <SectionTitle>Recent runs</SectionTitle>
            <SectionDescription>
              Each time a path ran for an alert, and how it ended.
            </SectionDescription>
          </SectionHeader>
          {runs.length === 0 ? (
            <EmptyStateContainer>
              <EmptyStateMedia>
                <ApiTrigger />
              </EmptyStateMedia>
              <EmptyStateTitle>No runs yet</EmptyStateTitle>
              <EmptyStateDescription>
                A run shows up here once an alert starts an enabled path.
              </EmptyStateDescription>
            </EmptyStateContainer>
          ) : (
            <EventList>
              {runs.map((run) => (
                <EscalationRunRow
                  key={run.id}
                  run={run}
                  pathName={pathName.get(run.pathId)}
                />
              ))}
            </EventList>
          )}
        </Section>
      ) : null}
    </SectionGroup>
  );
}
