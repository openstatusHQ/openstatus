import "server-only";
import type { RouterOutputs } from "@openstatus/api";

import { getQueryClient, trpc } from "@/lib/trpc/server";

import {
  HISTORY_DAYS,
  POPULAR_COMPONENTS_INPUT,
  POPULAR_SERVICES_INPUT,
} from "./query-inputs";

// Server halves of the client reads: a layout awaits the ones its page
// renders, then wraps the page in <HydrateClient>. Inputs match the client
// reads exactly, so the hydrated data is used without a refetch.

/** Backs the metadata and the layout's redirect, and hydrates the service page. */
export function serviceDetailOptions(slug: string) {
  return trpc.externalService.detail.queryOptions({
    slug,
    days: HISTORY_DAYS,
  });
}

/** Backs the metadata and the layout's redirects, and hydrates the component page. */
export function componentDetailOptions(args: {
  serviceSlug: string;
  componentSlug: string;
}) {
  return trpc.externalService.component.queryOptions({
    ...args,
    days: HISTORY_DAYS,
  });
}

export function prefetchGrid() {
  return getQueryClient().prefetchQuery(
    trpc.externalService.grid.queryOptions(),
  );
}

/** The grid, prefetched once per request and read back from the cache. */
export async function getPrefetchedGrid(): Promise<
  RouterOutputs["externalService"]["grid"]
> {
  await prefetchGrid();
  return (
    getQueryClient().getQueryData(trpc.externalService.grid.queryKey()) ?? []
  );
}

/** Data for <PopularStatus />: the pinned services and components. */
export function prefetchPopularStatus() {
  const queryClient = getQueryClient();
  return Promise.all([
    queryClient.prefetchQuery(
      trpc.externalService.serviceSummaries.queryOptions(
        POPULAR_SERVICES_INPUT,
      ),
    ),
    queryClient.prefetchQuery(
      trpc.externalService.componentSummaries.queryOptions(
        POPULAR_COMPONENTS_INPUT,
      ),
    ),
  ]);
}
