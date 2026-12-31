import { notFound } from "next/navigation";

import {
  DELIVERIES_PAGE_SIZE,
  nextDeliveriesOffset,
} from "@/data/webhooks.client";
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
  await Promise.all([
    fetchQueryOrNotFound(
      trpc.webhookEndpoint.get.queryOptions({ id: endpointId }),
    ),
    queryClient.prefetchQuery(trpc.webhookEndpoint.list.queryOptions()),
    queryClient.prefetchInfiniteQuery(
      trpc.webhookEndpoint.listDeliveries.infiniteQueryOptions(
        { endpointId, limit: DELIVERIES_PAGE_SIZE },
        { getNextPageParam: nextDeliveriesOffset },
      ),
    ),
  ]);

  return (
    <HydrateClient>
      <Client id={endpointId} />
    </HydrateClient>
  );
}
