import { REPORT_WINDOW_MINUTES } from "@openstatus/api/src/router/effective-status";
import type { Metadata } from "next";
import { notFound, permanentRedirect } from "next/navigation";
import { Suspense } from "react";

import { prefetchPopularStatus } from "@/app/(landing)/status/prefetch";
import { PopularStatus } from "@/app/(landing)/status/sections";
import {
  AgentHint,
  StatusCallout,
  StatusCalloutDescription,
  StatusCalloutLink,
  StatusCalloutTitle,
  StatusPage,
  StatusPageLoading,
} from "@/components/content/status/directory";
import { ButtonLink } from "@/content/mdx-components/button-link";
import { getServiceEscalation } from "@/lib/external-report-escalation";
import { cachedGetExternalServiceBySlug } from "@/lib/external-service-cache";
import {
  APP_URL,
  BASE_URL,
  defaultMetadata,
  markdownAlternate,
  ogMetadata,
  twitterMetadata,
} from "@/lib/metadata/shared-metadata";
import { HydrateClient, api } from "@/trpc/rq-server";

import { ServiceDetail } from "./client";

export const revalidate = 60;

// Without it a dynamic segment renders on every request and `revalidate`
// is ignored; an empty list renders each path on first visit, then caches it.
export function generateStaticParams() {
  return [];
}

const HISTORY_DAYS = 45;

type RouteParams = { id: string };

export async function generateMetadata(args: {
  params: Promise<RouteParams>;
}): Promise<Metadata> {
  const { id } = await args.params;
  try {
    const service = await cachedGetExternalServiceBySlug(id);
    if (!service) return { ...defaultMetadata, title: "Not Found" };

    const { escalated } = await getServiceEscalation(service);

    const title = escalated
      ? `Users reporting issues with ${service.name}. ${service.name} Status & Incidents`
      : `Is ${service.name} Down? ${service.name} Status & Incidents`;
    const description = escalated
      ? `Users are reporting problems with ${service.name} in the last ${REPORT_WINDOW_MINUTES} minutes. Check the live ${service.name} status, uptime over the last ${HISTORY_DAYS} days, and recent ${service.name} incidents tracked by openstatus.`
      : `Is ${service.name} down right now? Check the live ${service.name} status, uptime over the last ${HISTORY_DAYS} days, and recent ${service.name} incidents tracked by openstatus.`;
    const canonicalUrl = `${BASE_URL}/status/${service.slug}`;
    const ogImage = `${BASE_URL}/api/og/external-service?slug=${encodeURIComponent(service.slug)}`;
    const indexable = service.deletedAt == null;

    return {
      ...defaultMetadata,
      title,
      description,
      alternates: {
        canonical: canonicalUrl,
        ...markdownAlternate(`/status/${service.slug}`),
      },
      robots: {
        index: indexable,
        follow: true,
      },
      openGraph: {
        ...ogMetadata,
        title,
        description,
        url: canonicalUrl,
        images: [ogImage],
      },
      twitter: {
        ...twitterMetadata,
        title,
        description,
        images: [ogImage],
      },
    };
  } catch (err) {
    console.warn(`[status metadata] fallback for ${id}:`, err);
    return defaultMetadata;
  }
}

export default async function Page(args: { params: Promise<RouteParams> }) {
  const { id } = await args.params;
  const service = await cachedGetExternalServiceBySlug(id);
  if (!service) notFound();

  if (service.slug !== id) {
    permanentRedirect(`/status/${service.slug}`);
  }

  await Promise.all([
    api.externalService.detail.prefetch({
      slug: service.slug,
      days: HISTORY_DAYS,
    }),
    api.externalService.incidents.prefetch({ slug: service.slug }),
    api.externalService.components.prefetch({
      slug: service.slug,
      days: HISTORY_DAYS,
    }),
    api.externalService.reports.prefetch({
      slug: service.slug,
      days: HISTORY_DAYS,
    }),
    prefetchPopularStatus(),
  ]);

  return (
    <StatusPage>
      <HydrateClient>
        <Suspense
          fallback={
            <StatusPageLoading>
              Loading {service.name} status…
            </StatusPageLoading>
          }
        >
          <ServiceDetail slug={service.slug} days={HISTORY_DAYS} />
        </Suspense>
        <Suspense fallback={null}>
          <PopularStatus
            id="related"
            title="People also check"
            aside={null}
            exclude={{ service: service.slug }}
            limit={8}
          />
        </Suspense>
      </HydrateClient>

      <AgentHint markdownPath={`/status/${service.slug}.md`} />

      <StatusCallout>
        <StatusCalloutTitle>Looking for a status page?</StatusCalloutTitle>
        <StatusCalloutDescription>
          Every service needs a status page. Run yours with openstatus — see
          what a{" "}
          <StatusCalloutLink href="/status-page">
            hosted status page
          </StatusCalloutLink>{" "}
          includes.
        </StatusCalloutDescription>
        <ButtonLink href={`${APP_URL}?ref=status-service-bottom`}>
          Create your status page
        </ButtonLink>
      </StatusCallout>
    </StatusPage>
  );
}
