import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";

import {
  AgentHint,
  StatusSkeleton,
  StatusCallout,
  StatusCalloutDescription,
  StatusCalloutLink,
  StatusCalloutTitle,
  StatusPage,
  StatusBanner,
} from "../../../components/content/status/directory";
import { ButtonLink } from "../../../content/mdx-components/button-link";
import { sections } from "../../../content/sections";
import {
  APP_URL,
  BASE_URL,
  defaultMetadata,
  getListingMetadata,
} from "../../../lib/metadata/shared-metadata";
import { HydrateClient } from "../../../trpc/rq-server";
import { Client } from "./client";
import { getPrefetchedGrid, prefetchPopularStatus } from "./prefetch";
import { searchParamsCache } from "./search-params";
import { statusHref } from "./status-href";
import { buildStatusIndex } from "./status-index";

export const dynamic = "force-dynamic";

type PageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export async function generateMetadata(props: PageProps): Promise<Metadata> {
  const { q, page, letter } = await searchParamsCache.parse(props.searchParams);
  const hasQuery = q.trim() !== "";
  const metadata = getListingMetadata({
    ...sections.status,
    ogImage: `${BASE_URL}/api/og/external-service`,
  });
  const browsing = !hasQuery && (page > 1 || letter !== null);
  const label = letter === "0" ? "#" : letter?.toUpperCase();

  return {
    ...metadata,
    ...(browsing
      ? {
          title: [
            sections.status.title,
            label ? `services starting with ${label}` : null,
            page > 1 ? `page ${page}` : null,
          ]
            .filter(Boolean)
            .join(", "),
          alternates: {
            ...metadata.alternates,
            canonical: statusHref({ letter, page }),
          },
        }
      : {}),
    robots: hasQuery ? { index: false, follow: true } : defaultMetadata.robots,
  };
}

export default async function Page(props: PageProps) {
  const params = await searchParamsCache.parse(props.searchParams);
  const query = params.q.trim();
  const letter = query === "" ? params.letter : null;
  // Popular only renders on the bare index, so only prefetch it there.
  const landing = query === "" && letter === null && params.page <= 1;
  const [services] = await Promise.all([
    getPrefetchedGrid(),
    landing ? prefetchPopularStatus() : null,
  ]);
  const index = buildStatusIndex({
    services,
    q: query,
    page: params.page,
    letter: letter ?? undefined,
    popularSlugs: [],
  });
  // ?page=999 or ?page=0: send to the page actually shown, so the title and
  // canonical never name a page that does not exist.
  if (index.page !== params.page) {
    redirect(statusHref({ q: query, letter, page: index.page }));
  }
  return (
    <StatusPage>
      <StatusBanner href={`${APP_URL}?ref=status-index-top`}>
        Catch downtime instantly and keep your users in the loop with openstatus
      </StatusBanner>

      <HydrateClient>
        <Suspense fallback={<StatusSkeleton />}>
          <Client />
        </Suspense>
      </HydrateClient>

      <AgentHint markdownPath="/status.md" />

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
        <ButtonLink href={`${APP_URL}?ref=status-index-bottom`}>
          Create your status page
        </ButtonLink>
      </StatusCallout>
    </StatusPage>
  );
}
