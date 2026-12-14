"use client";

import {
  currentImpactsFromUpdates,
  peakImpactsFromUpdates,
} from "@openstatus/db/src/schema/page_components/constants";
import { Text } from "@openstatus/ui/components/custom/text";
import { useMutation, useQuery } from "@tanstack/react-query";
import { toast } from "sonner";

import {
  ComponentImpact,
  ComponentList,
  ComponentListActions,
  ComponentListEmpty,
  ComponentListItem,
  ComponentListName,
} from "@/components/content/detail/component-list";
import {
  DetailActions,
  DetailAside,
  DetailContent,
  DetailHeader,
  DetailInput,
  DetailMain,
  DetailMeta,
  DetailMetaItem,
  DetailMetaTime,
  DetailSection,
  DetailSectionTitle,
  DetailTitle,
  DetailTitleRow,
  DetailSectionCount,
} from "@/components/content/detail/detail";
import { Timeline } from "@/components/content/detail/timeline";
import { SectionGroup } from "@/components/content/layout/section";
import { Notifications } from "@/components/status-pages/notifications";
import { useUpdateDeliveries } from "@/components/status-pages/update-delivery";
import { StatusReportActions } from "@/components/status-reports/status-report-actions";
import { StatusReportComposer } from "@/components/status-reports/status-report-composer";
import { StatusReportProperties } from "@/components/status-reports/status-report-properties";
import {
  StatusReportOpenedTimelineItem,
  StatusReportTimelineItem,
} from "@/components/status-reports/status-report-timeline";
import { useInvalidateStatusReport } from "@/components/status-reports/use-invalidate-status-report";
import { toGroupNameLookup } from "@/data/page-components.client";
import { getPageUrl } from "@/data/status-pages.client";
import { reportStartedAt } from "@/data/status-reports.client";
import { useTRPC } from "@/lib/trpc/client";
import { errorMessage } from "@/lib/trpc/error";

export function Client({ id, pageId }: { id: number; pageId: number }) {
  const trpc = useTRPC();
  const { data: report } = useQuery(trpc.statusReport.get.queryOptions({ id }));
  const { data: page } = useQuery(trpc.page.get.queryOptions({ id: pageId }));
  const { data: workspace } = useQuery(trpc.workspace.get.queryOptions());

  const deliveries = useUpdateDeliveries(
    "status_report_update",
    report?.updates ?? [],
  );

  const invalidate = useInvalidateStatusReport(id);
  const update = useMutation(
    trpc.statusReport.updateStatus.mutationOptions({
      onSuccess: invalidate,
      onError: (error) => {
        toast.error(errorMessage(error, "Failed to save"));
      },
    }),
  );

  if (!report) return null;

  const publicUrl = `${getPageUrl(report.page)}/events/report/${report.id}`;
  const canNotify = workspace?.limits["status-subscribers"] === true;
  const updates = [...report.updates].sort(
    (a, b) => b.date.getTime() - a.date.getTime() || b.id - a.id,
  );
  const latest = updates[0];
  const currentImpacts = currentImpactsFromUpdates(report.updates);
  // peak, not current: a resolved report would always read operational
  const peakImpacts = peakImpactsFromUpdates(report.updates);
  const resolved = report.status === "resolved";
  const groupOf = toGroupNameLookup(
    page?.pageComponents ?? [],
    page?.pageComponentGroups ?? [],
  );

  return (
    <SectionGroup>
      <DetailHeader>
        <DetailTitleRow>
          <DetailTitle>
            <DetailInput
              aria-label="Title"
              required
              maxLength={256}
              disabled={update.isPending}
              value={report.title}
              onCommit={(title) => update.mutate({ id: report.id, title })}
            />
          </DetailTitle>
          <DetailActions>
            <StatusReportActions report={report} publicUrl={publicUrl} />
          </DetailActions>
        </DetailTitleRow>
        <DetailMeta>
          <DetailMetaItem>
            Opened <DetailMetaTime date={reportStartedAt(report)} />
          </DetailMetaItem>
          <DetailMetaItem>
            {updates.length} {updates.length === 1 ? "update" : "updates"}
          </DetailMetaItem>
          {latest ? (
            <DetailMetaItem>
              Last update <DetailMetaTime date={latest.date} />
            </DetailMetaItem>
          ) : null}
        </DetailMeta>
      </DetailHeader>
      <DetailContent>
        <DetailMain>
          <DetailSection>
            <DetailSectionTitle variant="heading">
              Updates
              <DetailSectionCount>{updates.length}</DetailSectionCount>
            </DetailSectionTitle>
            <Timeline>
              <StatusReportComposer
                report={report}
                currentImpacts={currentImpacts}
                pageComponents={page?.pageComponents ?? []}
                groups={page?.pageComponentGroups ?? []}
                canNotify={canNotify}
              />
              {updates.map((update, i) => (
                <StatusReportTimelineItem
                  key={update.id}
                  report={report}
                  update={update}
                  before={currentImpactsFromUpdates(updates.slice(i + 1))}
                  index={updates.length - i}
                  groupOf={groupOf}
                  delivery={deliveries?.get(update.id)}
                />
              ))}
              <StatusReportOpenedTimelineItem report={report} />
            </Timeline>
          </DetailSection>
        </DetailMain>
        <DetailAside>
          <DetailSection>
            <DetailSectionTitle>Properties</DetailSectionTitle>
            <StatusReportProperties report={report} publicUrl={publicUrl} />
          </DetailSection>
          <DetailSection>
            <DetailSectionTitle>Affected components</DetailSectionTitle>
            {report.pageComponents.length ? (
              <ComponentList>
                {report.pageComponents.map((component) => (
                  <ComponentListItem key={component.id}>
                    <ComponentListName group={groupOf.get(component.id)}>
                      {component.name}
                    </ComponentListName>
                    <ComponentListActions>
                      <ComponentImpact impact={peakImpacts.get(component.id)} />
                    </ComponentListActions>
                  </ComponentListItem>
                ))}
              </ComponentList>
            ) : (
              <ComponentListEmpty />
            )}
            {resolved ? null : (
              <Text as="p" tone="muted" size="sm">
                Peak impact so far. Change the current impact in the composer.
              </Text>
            )}
          </DetailSection>
          <DetailSection>
            <DetailSectionTitle>Notifications</DetailSectionTitle>
            <Notifications pageId={pageId} />
          </DetailSection>
        </DetailAside>
      </DetailContent>
    </SectionGroup>
  );
}
