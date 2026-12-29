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
  const pathId = Number(id);
  if (!Number.isInteger(pathId) || pathId <= 0) return notFound();

  await Promise.all([
    fetchQueryOrNotFound(trpc.escalationPath.get.queryOptions({ id: pathId })),
    getQueryClient().prefetchQuery(trpc.notification.list.queryOptions()),
    getQueryClient().prefetchQuery(trpc.alertSource.list.queryOptions()),
  ]);

  return (
    <HydrateClient>
      <Client id={pathId} />
    </HydrateClient>
  );
}
