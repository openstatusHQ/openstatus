import { ChatSessionProvider } from "@/components/chat/chat-session-context";
import {
  AppPageMain,
  AppPageSplit,
  AppPageSplitAside,
} from "@/components/content/layout/app-page";
import {
  AppHeader,
  AppHeaderActions,
  AppHeaderContent,
} from "@/components/content/nav/app-header";
import { AppSidebarTrigger } from "@/components/nav/app-sidebar";
import {
  RIGHT_SIDEBAR_COOKIE,
  getSidebarDefaultOpen,
} from "@/lib/sidebar-cookie";
import { HydrateClient, getQueryClient, trpc } from "@/lib/trpc/server";

import { Breadcrumb } from "./breadcrumb";
import { NavActions } from "./nav-actions";
import { Sidebar } from "./sidebar";

export default async function Layout({
  children,
}: {
  children: React.ReactNode;
}) {
  // Prefetch the conversation list so the right sidebar paints immediately.
  const queryClient = getQueryClient();
  await queryClient.prefetchQuery(trpc.chatSession.list.queryOptions());
  const defaultOpen = await getSidebarDefaultOpen(RIGHT_SIDEBAR_COOKIE, false);

  return (
    <HydrateClient>
      <ChatSessionProvider>
        <AppHeader>
          <AppHeaderContent>
            <AppSidebarTrigger />
            <Breadcrumb />
          </AppHeaderContent>
          <AppHeaderActions>
            <NavActions />
          </AppHeaderActions>
        </AppHeader>
        {/*
          The shadcn SidebarProvider wraps children in `min-h-svh`. Inside the
          dashboard's flex-col SidebarInset (which already sits below the
          AppHeader), that pushes the page past the viewport and adds spurious
          scroll. Override to flex-fit the remaining space.
        */}
        <AppPageSplit
          defaultOpen={defaultOpen}
          cookieName={RIGHT_SIDEBAR_COOKIE}
        >
          <AppPageMain>{children}</AppPageMain>
          <AppPageSplitAside>
            <Sidebar />
          </AppPageSplitAside>
        </AppPageSplit>
      </ChatSessionProvider>
    </HydrateClient>
  );
}
