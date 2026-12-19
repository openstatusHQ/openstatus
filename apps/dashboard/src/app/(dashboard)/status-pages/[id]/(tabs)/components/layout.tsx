import { notFound } from "next/navigation";

import { HydrateClient, getQueryClient, trpc } from "@/lib/trpc/server";

export default async function Layout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const pageId = Number.parseInt(id);
  if (Number.isNaN(pageId)) notFound();
  const queryClient = getQueryClient();

  await queryClient.prefetchQuery(
    trpc.pageComponent.list.queryOptions({ pageId }),
  );

  return <HydrateClient>{children}</HydrateClient>;
}
