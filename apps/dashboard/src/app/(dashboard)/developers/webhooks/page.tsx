import { HydrateClient, getQueryClient, trpc } from "@/lib/trpc/server";

import { Client } from "./client";

export default async function Page() {
  await getQueryClient().prefetchQuery(
    trpc.webhookEndpoint.list.queryOptions(),
  );

  return (
    <HydrateClient>
      <Client />
    </HydrateClient>
  );
}
