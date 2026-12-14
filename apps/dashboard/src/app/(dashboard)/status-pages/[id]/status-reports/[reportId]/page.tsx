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
  params: Promise<{ id: string; reportId: string }>;
}) {
  const { id, reportId } = await params;
  const pageId = Number(id);
  const statusReportId = Number(reportId);
  if (!Number.isInteger(pageId) || !Number.isInteger(statusReportId)) {
    notFound();
  }

  const queryClient = getQueryClient();
  const others = [
    queryClient.prefetchQuery(
      trpc.pageSubscriber.list.queryOptions({ pageId }),
    ),
    queryClient.prefetchQuery(
      trpc.incident.forStatusReport.queryOptions({ statusReportId }),
    ),
  ];
  const report = await fetchQueryOrNotFound(
    trpc.statusReport.get.queryOptions({ id: statusReportId }),
  );
  // the URL's page must own the report
  if (report.pageId !== pageId) notFound();
  // the delivery line is part of each update card's first paint
  await Promise.all([
    ...others,
    queryClient.prefetchQuery(
      trpc.pageUpdateDelivery.list.queryOptions({
        type: "status_report_update",
        updateIds: deliveryUpdateIds(report.updates),
      }),
    ),
  ]);

  return (
    <HydrateClient>
      <Client id={statusReportId} pageId={pageId} />
    </HydrateClient>
  );
}
