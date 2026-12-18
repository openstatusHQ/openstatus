"use client";

import type { RouterOutputs } from "@openstatus/api";
import { currentImpactsFromUpdates } from "@openstatus/db/src/schema/page_components/constants";
import { useMutation, useQuery } from "@tanstack/react-query";
import { toast } from "sonner";

import {
  DetailActions,
  DetailHeader,
  DetailInput,
  DetailMain,
  DetailSection,
  DetailSectionCount,
  DetailSectionTitle,
  DetailTitle,
  DetailTitleRow,
} from "@/components/content/detail/detail";
import {
  PropertiesInline,
  PropertiesPanel,
} from "@/components/content/detail/properties";
import { Timeline } from "@/components/content/detail/timeline";
import { AppPanel } from "@/components/content/layout/app-panel";
import { SectionGroup } from "@/components/content/layout/section";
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
import { useTRPC } from "@/lib/trpc/client";
import { errorMessage } from "@/lib/trpc/error";

export function Client({
  id,
  pageId,
  initialReport,
}: {
  id: number;
  pageId: number;
  initialReport: RouterOutputs["statusReport"]["get"];
}) {
  const trpc = useTRPC();
  // The client can hold this query without data at hydration: seed it, or
  // server and client disagree.
  const { data: report } = useQuery(
    trpc.statusReport.get.queryOptions({ id }, { initialData: initialReport }),
  );
  const { data: page } = useQuery(trpc.page.get.queryOptions({ id: pageId }));
  const { data: workspace } = useQuery(trpc.workspace.get.queryOptions());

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
  const currentImpacts = currentImpactsFromUpdates(report.updates);
  const groupOf = toGroupNameLookup(
    page?.pageComponents ?? [],
    page?.pageComponentGroups ?? [],
  );

  const properties = (
    <StatusReportProperties
      report={report}
      pageId={pageId}
      page={page}
      publicUrl={publicUrl}
    />
  );

  return (
    <>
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
          <PropertiesInline>{properties}</PropertiesInline>
        </DetailHeader>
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
                />
              ))}
              <StatusReportOpenedTimelineItem report={report} />
            </Timeline>
          </DetailSection>
        </DetailMain>
      </SectionGroup>
      <AppPanel view="status-report" kind="detail" title="Properties">
        <PropertiesPanel>{properties}</PropertiesPanel>
      </AppPanel>
    </>
  );
}
