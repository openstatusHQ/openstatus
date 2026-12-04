import { notFound } from "next/navigation";

import { HydrateClient, getQueryClient, trpc } from "@/lib/trpc/server";

import { Client } from "./client";

export default async function Page({
  params,
}: {
  params: Promise<{ id: string; period: string }>;
}) {
  const { id, period } = await params;
  const pageId = Number.parseInt(id);
  if (Number.isNaN(pageId)) notFound();
  const queryClient = getQueryClient();
  // a period without a report (no policy, before the page existed) is shown by the client
  await Promise.all([
    queryClient.prefetchQuery(
      trpc.slaReport.get.queryOptions({
        type: "page",
        entityId: pageId,
        period,
      }),
    ),
    queryClient.prefetchQuery(trpc.member.list.queryOptions()),
  ]);

  return (
    <HydrateClient>
      <Client />
    </HydrateClient>
  );
}
