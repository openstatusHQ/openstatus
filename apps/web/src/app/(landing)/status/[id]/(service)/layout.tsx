import { REPORT_WINDOW_MINUTES } from "@openstatus/api/src/router/effective-status";
import type { Metadata } from "next";
import { permanentRedirect } from "next/navigation";

import {
  prefetchPopularStatus,
  serviceDetailOptions,
} from "@/app/(landing)/status/prefetch";
import { HISTORY_DAYS } from "@/app/(landing)/status/query-inputs";
import {
  BASE_URL,
  defaultMetadata,
  markdownAlternate,
  ogMetadata,
  twitterMetadata,
} from "@/lib/metadata/shared-metadata";
import { isNotFound } from "@/lib/trpc/error";
import {
  HydrateClient,
  fetchQueryOrNotFound,
  getQueryClient,
  trpc,
} from "@/lib/trpc/server";

type RouteParams = { id: string };

export async function generateMetadata(args: {
  params: Promise<RouteParams>;
}): Promise<Metadata> {
  const { id } = await args.params;
  try {
    const { service, effective } = await getQueryClient().fetchQuery(
      serviceDetailOptions(id),
    );
    const { escalated } = effective;

    const title = escalated
      ? `Users reporting issues with ${service.name}. ${service.name} Status & Incidents`
      : `Is ${service.name} Down? ${service.name} Status & Incidents`;
    const description = escalated
      ? `Users are reporting problems with ${service.name} in the last ${REPORT_WINDOW_MINUTES} minutes. Check the live ${service.name} status, uptime over the last ${HISTORY_DAYS} days, and recent ${service.name} incidents tracked by openstatus.`
      : `Is ${service.name} down right now? Check the live ${service.name} status, uptime over the last ${HISTORY_DAYS} days, and recent ${service.name} incidents tracked by openstatus.`;
    const canonicalUrl = `${BASE_URL}/status/${service.slug}`;
    const ogImage = `${BASE_URL}/api/og/external-service?slug=${encodeURIComponent(service.slug)}`;
    return {
      ...defaultMetadata,
      title,
      description,
      alternates: {
        canonical: canonicalUrl,
        ...markdownAlternate(`/status/${service.slug}`),
      },
      robots: {
        index: service.indexable,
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
    if (isNotFound(err)) {
      return { ...defaultMetadata, title: "Not Found" };
    }
    console.warn(`[status metadata] fallback for ${id}:`, err);
    return defaultMetadata;
  }
}

export default async function Layout(args: {
  children: React.ReactNode;
  params: Promise<RouteParams>;
}) {
  const { id } = await args.params;
  const { service } = await fetchQueryOrNotFound(serviceDetailOptions(id));

  if (service.slug !== id) {
    permanentRedirect(`/status/${service.slug}`);
  }

  const queryClient = getQueryClient();
  await Promise.all([
    queryClient.prefetchQuery(
      trpc.externalService.incidents.queryOptions({ slug: service.slug }),
    ),
    queryClient.prefetchQuery(
      trpc.externalService.components.queryOptions({
        slug: service.slug,
        days: HISTORY_DAYS,
      }),
    ),
    queryClient.prefetchQuery(
      trpc.externalService.reports.queryOptions({
        slug: service.slug,
        days: HISTORY_DAYS,
      }),
    ),
    prefetchPopularStatus(),
  ]);

  return <HydrateClient>{args.children}</HydrateClient>;
}
