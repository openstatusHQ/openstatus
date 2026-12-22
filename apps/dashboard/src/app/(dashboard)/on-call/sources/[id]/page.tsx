import { notFound } from "next/navigation";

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
  const sourceId = Number(id);
  if (!Number.isInteger(sourceId) || sourceId <= 0) return notFound();

  const queryClient = getQueryClient();
  await Promise.all([
    fetchQueryOrNotFound(trpc.alertSource.get.queryOptions({ id: sourceId })),
    queryClient.prefetchQuery(
      trpc.alertSource.getSecret.queryOptions({ id: sourceId }),
    ),
    queryClient.prefetchQuery(trpc.alertSource.listPresets.queryOptions()),
    queryClient.prefetchQuery(
      trpc.alertSource.listEvents.queryOptions({ sourceId }),
    ),
  ]);

  return (
    <HydrateClient>
      <Client id={sourceId} />
    </HydrateClient>
  );
}
