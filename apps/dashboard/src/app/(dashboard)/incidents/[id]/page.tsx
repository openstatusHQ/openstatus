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
  const incidentId = Number(id);
  if (!Number.isInteger(incidentId)) return notFound();

  const queryClient = getQueryClient();
  await Promise.all([
    fetchQueryOrNotFound(trpc.incident.get.queryOptions({ id: incidentId })),
    // null until resolved: fetched for every incident so server and client agree.
    // a missing incident is the 404 the guarded fetch above renders
    queryClient.prefetchQuery(
      trpc.incident.getPostmortem.queryOptions(
        { id: incidentId },
        { meta: { expectNotFound: true } },
      ),
    ),
    queryClient.prefetchQuery(
      trpc.incident.listEvents.queryOptions({ id: incidentId }),
    ),
    queryClient.prefetchQuery(trpc.member.list.queryOptions()),
  ]);

  return (
    <HydrateClient>
      <Client id={incidentId} />
    </HydrateClient>
  );
}
