import { notFound } from "next/navigation";

import { HydrateClient, getQueryClient, trpc } from "@/lib/trpc/server";

import { Client } from "./client";

export default async function Page({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id <= 0) return notFound();

  const queryClient = getQueryClient();
  try {
    await queryClient.fetchQuery(trpc.draft.get.queryOptions({ id }));
  } catch {
    // deleted after its retention, or another workspace's
    return notFound();
  }

  return (
    <HydrateClient>
      <Client id={id} />
    </HydrateClient>
  );
}
