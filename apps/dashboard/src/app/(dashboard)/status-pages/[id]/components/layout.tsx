import { notFound } from "next/navigation";

import { Sidebar } from "@/app/(dashboard)/status-pages/[id]/sidebar";
import {
  AppPageSplit,
  AppPageSplitAside,
  AppPageSplitContent,
} from "@/components/content/layout/app-page";
import {
  RIGHT_SIDEBAR_COOKIE,
  getSidebarDefaultOpen,
} from "@/lib/sidebar-cookie";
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
  const defaultOpen = await getSidebarDefaultOpen(RIGHT_SIDEBAR_COOKIE, false);

  return (
    <HydrateClient>
      <AppPageSplit defaultOpen={defaultOpen} cookieName={RIGHT_SIDEBAR_COOKIE}>
        <AppPageSplitContent>{children}</AppPageSplitContent>
        <AppPageSplitAside>
          <Sidebar />
        </AppPageSplitAside>
      </AppPageSplit>
    </HydrateClient>
  );
}
