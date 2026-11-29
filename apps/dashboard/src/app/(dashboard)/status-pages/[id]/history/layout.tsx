import {
  AppPageSplit,
  AppPageSplitAside,
  AppPageSplitContent,
} from "@/components/content/layout/app-page";
import {
  RIGHT_SIDEBAR_COOKIE,
  getSidebarDefaultOpen,
} from "@/lib/sidebar-cookie";
import { HydrateClient } from "@/lib/trpc/server";

import { Sidebar } from "../sidebar";

export default async function Layout({
  children,
}: {
  children: React.ReactNode;
  params: Promise<{ id: string }>;
}) {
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
