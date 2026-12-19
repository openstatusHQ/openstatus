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
    (async () => {
      const incident = await fetchQueryOrNotFound(
        trpc.incident.get.queryOptions({ id: incidentId }),
      );
      // the postmortem query is only enabled once resolved
      if (incident.status === "resolved") {
        await queryClient.prefetchQuery(
          trpc.incident.getPostmortem.queryOptions({ id: incidentId }),
        );
      }
    })(),
    queryClient.prefetchQuery(
      trpc.incident.listEvents.queryOptions({ id: incidentId }),
    ),
    queryClient.prefetchQuery(trpc.member.list.queryOptions()),
  ]);

  // The client can hold this query without data at hydration: seed it, or
  // server and client disagree.
  const postmortem = queryClient.getQueryData(
    trpc.incident.getPostmortem.queryKey({ id: incidentId }),
  );

  return (
    <HydrateClient>
      <Client id={incidentId} initialPostmortem={postmortem} />
    </HydrateClient>
  );
}
