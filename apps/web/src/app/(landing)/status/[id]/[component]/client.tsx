"use client";

import { Stack } from "@openstatus/ui/components/custom/stack";
import { Text } from "@openstatus/ui/components/custom/text";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";

import { HistoryBars } from "@/app/(landing)/status/[id]/history-bars";
import { IncidentRows } from "@/app/(landing)/status/[id]/incidents";
import { ReportIssue } from "@/app/(landing)/status/[id]/report-issue";
import {
  getCheckerHref,
  getComponentFullName,
  getHost,
  getStatusAnswer,
  isFresh,
  isStale,
  problemRank,
  summarizeHistory,
} from "@/app/(landing)/status/utils";
import { JsonLd } from "@/components/common/json-ld";
import { AnswerBox, AnswerLink } from "@/components/content/status/answer-box";
import {
  ServiceList,
  StatusLead,
  StatusPageError,
  StatusPageLoading,
  StatusSection,
  StatusTitle,
  StatusTitleGroup,
} from "@/components/content/status/directory";
import { BASE_URL } from "@/lib/metadata/shared-metadata";
import {
  createJsonLDGraph,
  getJsonLDBreadcrumbList,
  getJsonLDFAQPage,
  getJsonLDWebPage,
} from "@/lib/metadata/structured-data";
import { useTRPC } from "@/lib/trpc/client";

const SIBLINGS_SHOWN = 12;

function jsonLd(args: {
  serviceName: string;
  componentName: string;
  fullName: string;
  serviceUrl: string;
  componentUrl: string;
  answer: string;
}) {
  return createJsonLDGraph([
    getJsonLDWebPage({
      name: `${args.fullName} Status`,
      url: args.componentUrl,
    }),
    getJsonLDFAQPage([
      {
        question: `Is ${args.fullName} down?`,
        answer: args.answer,
      },
    ]),
    getJsonLDBreadcrumbList([
      { name: "External Status", url: `${BASE_URL}/status` },
      { name: args.serviceName, url: args.serviceUrl },
      { name: args.componentName, url: args.componentUrl },
    ]),
  ]);
}

function OtherComponents({
  serviceSlug,
  serviceName,
  currentSlug,
}: {
  serviceSlug: string;
  serviceName: string;
  currentSlug: string;
}) {
  // days:1 keeps history minimal; this sibling list only needs name and status.
  const trpc = useTRPC();
  const { data } = useQuery(
    trpc.externalService.components.queryOptions({
      slug: serviceSlug,
      days: 1,
    }),
  );
  const others = (data?.components ?? [])
    .filter((c) => c.slug !== currentSlug)
    .sort((a, b) => problemRank(b) - problemRank(a) || a.position - b.position);
  if (others.length === 0) return null;

  return (
    <StatusSection
      id="siblings"
      title={`Other ${serviceName} components`}
      count={String(others.length)}
      aside={
        <AnswerLink href={`/status/${serviceSlug}#components`}>
          All of {serviceName}
        </AnswerLink>
      }
    >
      <ServiceList
        services={others.slice(0, SIBLINGS_SHOWN).map((c) => ({
          slug: c.slug,
          href: `/status/${serviceSlug}/${c.slug}`,
          name: c.name,
          indicator: c.indicator,
          status: c.status,
        }))}
      />
    </StatusSection>
  );
}

export function ComponentDetail({
  serviceSlug,
  componentSlug,
  days,
}: {
  serviceSlug: string;
  componentSlug: string;
  days: number;
}) {
  const trpc = useTRPC();
  const { data, isError, refetch } = useQuery(
    trpc.externalService.component.queryOptions({
      serviceSlug,
      componentSlug,
      days,
    }),
  );

  if (!data && isError) {
    return (
      <StatusPageError onRetry={() => refetch()}>
        The status could not be loaded.
      </StatusPageError>
    );
  }
  if (!data) return <StatusPageLoading>Loading status…</StatusPageLoading>;
  if (!data.found || !data.service || !data.component) return null;
  const { service, component, history, incidents, overlayIncidents } = data;
  const checkerHref = getCheckerHref(service.url);

  const fullName = getComponentFullName(service.name, component.name);
  // `component.stale` is the 24h hide-from-index window; "live" is STALE_THRESHOLD_MS (2h).
  const hasLiveData = isFresh(component.lastFetchedAt);
  const stale = component.lastFetchedAt > 0 && isStale(component.lastFetchedAt);
  const answer = getStatusAnswer({
    name: fullName,
    indicator: component.indicator,
    status: component.status,
    hasLiveData,
  });
  const summary = summarizeHistory(history);

  const serviceUrl = `${BASE_URL}/status/${service.slug}`;
  const componentUrl = `${serviceUrl}/${component.slug}`;
  const ld = jsonLd({
    serviceName: service.name,
    componentName: component.name,
    fullName,
    serviceUrl,
    componentUrl,
    answer,
  });

  return (
    <Stack gap="10">
      <JsonLd graph={ld} />

      <Stack gap="3">
        <StatusTitleGroup>
          <StatusTitle spacing="byline">Is {fullName} down?</StatusTitle>
          <StatusLead tone="muted" size="sm">
            Part of{" "}
            <Link prefetch={false} href={`/status/${service.slug}`}>
              {service.name} status
            </Link>
            {component.groupName ? <> · {component.groupName}</> : null}
          </StatusLead>
        </StatusTitleGroup>
        <AnswerBox
          answer={answer}
          indicator={hasLiveData ? component.indicator : ""}
          status={hasLiveData ? component.status : ""}
          message={component.description ?? undefined}
          checkedAt={component.lastFetchedAt}
          stale={stale}
          reporters={component.reporters}
          links={
            <>
              <AnswerLink href={`/status/${service.slug}`}>
                All of {service.name}
              </AnswerLink>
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
          name={fullName}
          componentSlug={component.slug}
        />
      </Stack>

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

      <StatusSection
        id="incidents"
        title={`Incidents affecting ${component.name}`}
        aside={
          <AnswerLink href={service.statusPageUrl} external>
            Full history
          </AnswerLink>
        }
      >
        {incidents.length === 0 ? (
          <Text as="p" tone="muted">
            No incidents affecting {component.name} recently.
          </Text>
        ) : (
          <IncidentRows
            incidents={incidents}
            statusPageUrl={service.statusPageUrl}
          />
        )}
      </StatusSection>

      <OtherComponents
        serviceSlug={service.slug}
        serviceName={service.name}
        currentSlug={component.slug}
      />
    </Stack>
  );
}
