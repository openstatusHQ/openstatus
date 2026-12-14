import { notFound } from "next/navigation";

import { WebhooksUnavailable } from "@/app/(dashboard)/developers/webhooks/client";
import { DELIVERIES_PAGE_SIZE } from "@/data/webhooks.client";
import {
  HydrateClient,
  fetchQueryOrNotFound,
  getQueryClient,
  trpc,
} from "@/lib/trpc/server";

import { Client } from "./client";

export default async function Page({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const endpointId = Number(id);
  if (!Number.isInteger(endpointId) || endpointId <= 0) return notFound();

  const queryClient = getQueryClient();
  const workspace = await queryClient.fetchQuery(
    trpc.workspace.get.queryOptions(),
  );
  if (!workspace.features.includes("webhook-events")) {
    return <WebhooksUnavailable />;
  }

  await Promise.all([
    fetchQueryOrNotFound(
      trpc.webhookEndpoint.get.queryOptions({ id: endpointId }),
    ),
    queryClient.prefetchQuery(trpc.webhookEndpoint.list.queryOptions()),
    queryClient.prefetchInfiniteQuery(
      trpc.webhookEndpoint.listDeliveries.infiniteQueryOptions(
        { endpointId, limit: DELIVERIES_PAGE_SIZE },
        { getNextPageParam: (page) => page?.nextCursor ?? undefined },
      ),
    ),
  ]);

  return (
    <HydrateClient>
      <Client id={endpointId} />
    </HydrateClient>
  );
}
