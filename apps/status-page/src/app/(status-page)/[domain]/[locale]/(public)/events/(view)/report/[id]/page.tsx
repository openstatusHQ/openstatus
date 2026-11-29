"use client";

import { Stack } from "@openstatus/ui/components/custom/stack";
import { useQuery } from "@tanstack/react-query";
import { useExtracted } from "next-intl";
import { useParams } from "next/navigation";

import { ButtonBack } from "../../../../../../../../../components/common/button/back";
import { ButtonCopyLink } from "../../../../../../../../../components/common/button/copy-link";
import { PageToolbar } from "../../../../../../../../../components/content/layout/page-shell";
import { StatusBlankEvents } from "../../../../../../../../../components/content/status/blank";
import { StatusEventTitleInline } from "../../../../../../../../../components/content/status/blocks";
import {
  StatusEvent,
  StatusEventAffected,
  StatusEventAffectedBadge,
  StatusEventAside,
  StatusEventContent,
  StatusEventDate,
  StatusEventTimelineReport,
  StatusEventTitleCheck,
} from "../../../../../../../../../components/status-page/status-events";
import { updatesWithImpactChanges } from "../../../../../../../../../lib/report-impacts";
import { useTRPC } from "../../../../../../../../../lib/trpc/client";

export default function ReportPage() {
  const t = useExtracted();
  const trpc = useTRPC();
  const { id, domain } = useParams<{ id: string; domain: string }>();
  const { data: report } = useQuery(
    trpc.statusPage.getReport.queryOptions({ id: Number(id), slug: domain }),
  );

  if (!report) {
    return (
      <StatusBlankEvents
        title={t("Report not found")}
        description={t("The report you are looking for does not exist.")}
      />
    );
  }

  const updates = report.statusReportUpdates.sort(
    (a, b) => b.date.getTime() - a.date.getTime(),
  );
  const firstUpdate = updates[updates.length - 1];
  const lastUpdate = updates[0];

  const updatesWithImpacts = updatesWithImpactChanges(report);

  // HACKY: LEGACY: only resolved via report and not via report update
  const isReportResolvedOnly =
    report.status === "resolved" && lastUpdate?.status !== "resolved";

  return (
    <Stack gap="4">
      <PageToolbar>
        <ButtonBack href="../" />
        <ButtonCopyLink />
      </PageToolbar>
      <StatusEvent>
        <StatusEventAside>
          <StatusEventDate
            date={firstUpdate?.date ?? report.createdAt ?? new Date()}
          />
        </StatusEventAside>
        <StatusEventContent hoverable={false}>
          <StatusEventTitleInline>
            {report.title}
            {isReportResolvedOnly ? <StatusEventTitleCheck /> : null}
          </StatusEventTitleInline>
          {report.statusReportsToPageComponents.length > 0 ? (
            <StatusEventAffected>
              {report.statusReportsToPageComponents.map((affected) => (
                <StatusEventAffectedBadge key={affected.pageComponent.id}>
                  {affected.pageComponent.name}
                </StatusEventAffectedBadge>
              ))}
            </StatusEventAffected>
          ) : null}
          <StatusEventTimelineReport updates={updatesWithImpacts} />
        </StatusEventContent>
      </StatusEvent>
    </Stack>
  );
}
