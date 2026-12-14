import { notFound } from "next/navigation";

import { deliveryUpdateIds } from "@/data/page-update-delivery";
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
  params: Promise<{ id: string; maintenanceId: string }>;
}) {
  const { id, maintenanceId } = await params;
  const pageId = Number(id);
  const maintenanceIdNumber = Number(maintenanceId);
  if (!Number.isInteger(pageId) || !Number.isInteger(maintenanceIdNumber)) {
    notFound();
  }

  const queryClient = getQueryClient();
  const subscribers = queryClient.prefetchQuery(
    trpc.pageSubscriber.list.queryOptions({ pageId }),
  );
  const maintenance = await fetchQueryOrNotFound(
    trpc.maintenance.get.queryOptions({ id: maintenanceIdNumber }),
  );
  // the URL's page must own the maintenance
  if (maintenance.pageId !== pageId) notFound();
  // the delivery line is part of each update card's first paint
  await Promise.all([
    subscribers,
    queryClient.prefetchQuery(
      trpc.pageUpdateDelivery.list.queryOptions({
        type: "maintenance_update",
        updateIds: deliveryUpdateIds(maintenance.updates),
      }),
    ),
  ]);

  return (
    <HydrateClient>
      <Client id={maintenanceIdNumber} pageId={pageId} />
    </HydrateClient>
  );
}
