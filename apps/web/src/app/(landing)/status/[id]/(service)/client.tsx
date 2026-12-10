"use client";

import { Stack } from "@openstatus/ui/components/custom/stack";
import { useQuery } from "@tanstack/react-query";

import { AffectedNow } from "@/app/(landing)/status/[id]/affected-now";
import { HistoryBars } from "@/app/(landing)/status/[id]/history-bars";
import { Incidents } from "@/app/(landing)/status/[id]/incidents";
import { ReportIssue } from "@/app/(landing)/status/[id]/report-issue";
import { ServiceComponents } from "@/app/(landing)/status/[id]/service-components";
import { UserReports } from "@/app/(landing)/status/[id]/user-reports";
import {
  getCheckerHref,
  getHost,
  getStatusAnswer,
  isStale,
  summarizeHistory,
} from "@/app/(landing)/status/utils";
import { JsonLd } from "@/components/common/json-ld";
import { AnswerBox, AnswerLink } from "@/components/content/status/answer-box";
import {
  StatusPageError,
  StatusPageLoading,
  StatusSection,
  StatusTitle,
} from "@/components/content/status/directory";
import { BASE_URL } from "@/lib/metadata/shared-metadata";
import {
  createJsonLDGraph,
  getJsonLDBreadcrumbList,
  getJsonLDFAQPage,
  getJsonLDService,
  getJsonLDWebPage,
} from "@/lib/metadata/structured-data";
import { useTRPC } from "@/lib/trpc/client";

function jsonLd(args: {
  serviceName: string;
  serviceUrl: string;
  canonicalUrl: string;
  answer: string;
}) {
  return createJsonLDGraph([
    getJsonLDService({ name: args.serviceName, url: args.serviceUrl }),
    getJsonLDWebPage({
      name: `${args.serviceName} Status`,
      url: args.canonicalUrl,
    }),
    getJsonLDFAQPage([
      { question: `Is ${args.serviceName} down?`, answer: args.answer },
    ]),
    getJsonLDBreadcrumbList([
      { name: "External Status", url: `${BASE_URL}/status` },
      { name: args.serviceName, url: args.canonicalUrl },
    ]),
  ]);
}

const GENERIC_MESSAGES = new Set([
  "",
  "all systems operational",
  "status unavailable",
]);

export function ServiceDetail({ slug, days }: { slug: string; days: number }) {
  const trpc = useTRPC();
  const { data, isError, refetch } = useQuery(
    trpc.externalService.detail.queryOptions({ slug, days }),
  );
  if (!data && isError) {
    return (
      <StatusPageError onRetry={() => refetch()}>
        The status could not be loaded.
      </StatusPageError>
    );
  }
  if (!data) return <StatusPageLoading>Loading status…</StatusPageLoading>;
  const { service, latest, history, effective, overlayIncidents, reports } =
    data;

  const fetchedAt = latest?.lastFetchedAt ?? 0;
  const stale = fetchedAt > 0 && isStale(fetchedAt);
  const hasLiveData = fetchedAt > 0 && !stale;
  const answer = getStatusAnswer({
    name: service.name,
    indicator: effective.indicator,
    status: effective.status,
    hasLiveData,
  });
  const message = latest?.statusMessage ?? "";
  const showMessage = !GENERIC_MESSAGES.has(message.trim().toLowerCase());
  const checkerHref = getCheckerHref(service.url);
  const summary = summarizeHistory(history);

  const canonicalUrl = `${BASE_URL}/status/${service.slug}`;
  const ld = jsonLd({
    serviceName: service.name,
    serviceUrl: service.url,
    canonicalUrl,
    answer,
  });

  return (
    <Stack gap="10">
      <JsonLd graph={ld} />

      <Stack gap="3">
        <StatusTitle>Is {service.name} down?</StatusTitle>
        <AnswerBox
          answer={answer}
          indicator={hasLiveData ? effective.indicator : ""}
          status={hasLiveData ? effective.status : ""}
          message={showMessage ? `${service.name} says: ${message}` : undefined}
          checkedAt={fetchedAt}
          stale={stale}
          reporters={reports.reporters}
          links={
            <>
              <AnswerLink href={service.statusPageUrl} external>
                Official status page
              </AnswerLink>
              {checkerHref ? (
                <AnswerLink href={checkerHref}>
                  Test {getHost(service.url)} from 28 regions
                </AnswerLink>
              ) : null}
            </>
          }
        />
        <ReportIssue
          slug={service.slug}
          name={service.name}
          days={days}
          allowComponentSelect
        />
      </Stack>

      <AffectedNow
        slug={service.slug}
        serviceName={service.name}
        statusPageUrl={service.statusPageUrl}
        days={days}
      />

      <StatusSection
        id="history"
        title={`Last ${days} days`}
        aside={
          summary.tracked > 0
            ? `${summary.tracked - summary.issueDays} of ${summary.tracked} tracked days without issues`
            : "No history yet"
        }
      >
        <HistoryBars daily={history} days={days} incidents={overlayIncidents} />
      </StatusSection>

      <UserReports slug={service.slug} serviceName={service.name} days={days} />

      <ServiceComponents
        slug={service.slug}
        serviceName={service.name}
        days={days}
      />

      <Incidents
        slug={service.slug}
        serviceName={service.name}
        statusPageUrl={service.statusPageUrl}
      />
    </Stack>
  );
}
