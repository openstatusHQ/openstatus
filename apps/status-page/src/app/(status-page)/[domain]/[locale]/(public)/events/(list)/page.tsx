"use client";

import {
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@openstatus/ui/components/ui/tabs";
import { useQuery } from "@tanstack/react-query";
import { useExtracted } from "next-intl";
import { useParams } from "next/navigation";
import { useQueryStates } from "nuqs";

import { StatusBlankEvents } from "../../../../../../../components/content/status/blank";
import {
  StatusCardLink,
  StatusEventTabs,
  StatusEventTitleInline,
} from "../../../../../../../components/content/status/blocks";
import {
  StatusEvent,
  StatusEventAffected,
  StatusEventAffectedBadge,
  StatusEventAside,
  StatusEventContent,
  StatusEventDate,
  StatusEventGroup,
  StatusEventTimelineMaintenance,
  StatusEventTimelineReport,
  StatusEventTitle,
  StatusEventTitleCheck,
} from "../../../../../../../components/status-page/status-events";
import { updatesWithImpactChanges } from "../../../../../../../lib/report-impacts";
import { useTRPC } from "../../../../../../../lib/trpc/client";
import { searchParamsParsers } from "./search-params";

export default function Page() {
  const t = useExtracted();
  const [{ tab }, setSearchParams] = useQueryStates(searchParamsParsers);
  const { domain } = useParams<{ domain: string }>();
  const trpc = useTRPC();
  const { data: page } = useQuery(
    trpc.statusPage.get.queryOptions({ slug: domain }),
  );

  if (!page) return null;

  const { statusReports, maintenances } = page;

  return (
    <StatusEventTabs
      defaultValue={tab}
      onValueChange={(value) =>
        setSearchParams({ tab: value as "reports" | "maintenances" })
      }
    >
      <TabsList>
        <TabsTrigger value="reports">{t("Reports")}</TabsTrigger>
        <TabsTrigger value="maintenances">{t("Maintenances")}</TabsTrigger>
      </TabsList>
      <TabsContent value="reports">
        <StatusEventGroup>
          {statusReports.length > 0 ? (
            statusReports.map((report) => {
              const updates = report.statusReportUpdates.sort(
                (a, b) => b.date.getTime() - a.date.getTime(),
              );
              const firstUpdate = updates[updates.length - 1];
              const lastUpdate = updates[0];
              // NOTE: updates are sorted descending by date
              const startedAt =
                firstUpdate?.date ?? report.createdAt ?? new Date();
              // HACKY: LEGACY: only resolved via report and not via report update
              const isReportResolvedOnly =
                report.status === "resolved" &&
                lastUpdate?.status !== "resolved";
              return (
                <StatusEvent key={report.id}>
                  <StatusEventAside>
                    <StatusEventDate date={startedAt} />
                  </StatusEventAside>
                  <StatusCardLink href={`./events/report/${report.id}`}>
                    <StatusEventContent>
                      <StatusEventTitleInline>
                        {report.title}
                        {isReportResolvedOnly ? (
                          <StatusEventTitleCheck />
                        ) : null}
                      </StatusEventTitleInline>
                      {report.statusReportsToPageComponents.length > 0 ? (
                        <StatusEventAffected>
                          {report.statusReportsToPageComponents.map(
                            (affected) => (
                              <StatusEventAffectedBadge
                                key={affected.pageComponent.id}
                              >
                                {affected.pageComponent.name}
                              </StatusEventAffectedBadge>
                            ),
                          )}
                        </StatusEventAffected>
                      ) : null}
                      <StatusEventTimelineReport
                        updates={updatesWithImpactChanges(report)}
                      />
                    </StatusEventContent>
                  </StatusCardLink>
                </StatusEvent>
              );
            })
          ) : (
            <StatusBlankEvents />
          )}
        </StatusEventGroup>
      </TabsContent>
      <TabsContent value="maintenances">
        <StatusEventGroup>
          {maintenances.length > 0 ? (
            maintenances.map((maintenance) => {
              return (
                <StatusEvent key={maintenance.id}>
                  <StatusEventAside>
                    <StatusEventDate date={maintenance.from} />
                  </StatusEventAside>
                  <StatusCardLink
                    href={`./events/maintenance/${maintenance.id}`}
                  >
                    <StatusEventContent>
                      <StatusEventTitle>{maintenance.title}</StatusEventTitle>
                      {maintenance.maintenancesToPageComponents.length > 0 ? (
                        <StatusEventAffected>
                          {maintenance.maintenancesToPageComponents.map(
                            (affected) => (
                              <StatusEventAffectedBadge
                                key={affected.pageComponent.id}
                              >
                                {affected.pageComponent.name}
                              </StatusEventAffectedBadge>
                            ),
                          )}
                        </StatusEventAffected>
                      ) : null}
                      <StatusEventTimelineMaintenance
                        maintenance={maintenance}
                      />
                    </StatusEventContent>
                  </StatusCardLink>
                </StatusEvent>
              );
            })
          ) : (
            <StatusBlankEvents
              title={t("No maintenances found")}
              description={t("No maintenances found for this status page.")}
            />
          )}
        </StatusEventGroup>
      </TabsContent>
    </StatusEventTabs>
  );
}
