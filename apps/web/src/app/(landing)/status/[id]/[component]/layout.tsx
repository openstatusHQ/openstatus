import type { Metadata } from "next";
import { notFound, permanentRedirect } from "next/navigation";

import {
  componentDetailOptions,
  prefetchPopularStatus,
} from "@/app/(landing)/status/prefetch";
import { HISTORY_DAYS } from "@/app/(landing)/status/query-inputs";
import { getComponentFullName } from "@/app/(landing)/status/utils";
import {
  BASE_URL,
  defaultMetadata,
  markdownAlternate,
  ogMetadata,
  twitterMetadata,
} from "@/lib/metadata/shared-metadata";
import { HydrateClient, getQueryClient, trpc } from "@/lib/trpc/server";

type RouteParams = { id: string; component: string };

function componentOptions(params: RouteParams) {
  return componentDetailOptions({
    serviceSlug: params.id,
    componentSlug: params.component,
  });
}

export async function generateMetadata(args: {
  params: Promise<RouteParams>;
}): Promise<Metadata> {
  const params = await args.params;
  const result = await getQueryClient()
    .fetchQuery(componentOptions(params))
    .catch((err: unknown) => {
      console.warn(
        `[status metadata] fallback for ${params.id}/${params.component}:`,
        err,
      );
      return null;
    });
  if (!result) return defaultMetadata;
  const { service, component } = result;
  if (!service || !component) {
    return { ...defaultMetadata, title: "Not Found" };
  }

  const fullName = getComponentFullName(service.name, component.name);
  const title = `Is ${fullName} Down? ${fullName} Status & History`;
  const description = `Is ${component.name} (${service.name}) down right now? Check the live status, uptime over the last ${HISTORY_DAYS} days, and recent incidents for ${component.name}, part of the ${service.name} status tracked by openstatus.`;
  const canonicalUrl = `${BASE_URL}/status/${service.slug}/${component.slug}`;
  const ogImage = `${BASE_URL}/api/og/external-service?slug=${encodeURIComponent(service.slug)}&component=${encodeURIComponent(component.slug)}`;
  const indexable = service.indexable && !component.stale;

  return {
    ...defaultMetadata,
    title,
    description,
    alternates: {
      canonical: canonicalUrl,
      ...markdownAlternate(`/status/${service.slug}/${component.slug}`),
    },
    robots: { index: indexable, follow: true },
    openGraph: {
      ...ogMetadata,
      title,
      description,
      url: canonicalUrl,
      images: [ogImage],
    },
    twitter: { ...twitterMetadata, title, description, images: [ogImage] },
  };
}

export default async function Layout(args: {
  children: React.ReactNode;
  params: Promise<RouteParams>;
}) {
  const params = await args.params;
  const queryClient = getQueryClient();
  const { service, component } = await queryClient.fetchQuery(
    componentOptions(params),
  );
  if (!service || !component) notFound();

  if (service.slug !== params.id) {
    permanentRedirect(`/status/${service.slug}/${params.component}`);
  }
  if (component.slug !== params.component) {
    permanentRedirect(`/status/${service.slug}/${component.slug}`);
  }

  await Promise.all([
    // Sibling list is rendered on the server so its links are crawlable.
    queryClient.prefetchQuery(
      trpc.externalService.components.queryOptions({
        slug: service.slug,
        days: 1,
      }),
    ),
    prefetchPopularStatus(),
  ]);

  return <HydrateClient>{args.children}</HydrateClient>;
}
