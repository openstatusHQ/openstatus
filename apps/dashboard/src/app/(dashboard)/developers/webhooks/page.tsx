import { HydrateClient, getQueryClient, trpc } from "@/lib/trpc/server";

import { Client } from "./client";

export default async function Page() {
  const queryClient = getQueryClient();
  const workspace = await queryClient.fetchQuery(
    trpc.workspace.get.queryOptions(),
  );
  if (workspace.features.includes("webhook-events")) {
    await queryClient.prefetchQuery(trpc.webhookEndpoint.list.queryOptions());
  }

  return (
    <HydrateClient>
      <Client />
    </HydrateClient>
  );
}
