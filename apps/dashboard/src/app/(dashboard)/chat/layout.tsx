import { ChatSessionProvider } from "@/components/chat/chat-session-context";
import { AppPageMain } from "@/components/content/layout/app-page";
import {
  AppHeader,
  AppHeaderActions,
  AppHeaderContent,
} from "@/components/content/nav/app-header";
import { AppSidebarTrigger } from "@/components/nav/app-sidebar";
import { HydrateClient, getQueryClient, trpc } from "@/lib/trpc/server";

import { Breadcrumb } from "./breadcrumb";
import { NavActions } from "./nav-actions";
import { Sidebar } from "./sidebar";

export default async function Layout({
  children,
}: {
  children: React.ReactNode;
}) {
  // Prefetch the conversation list so the panel paints immediately.
  const queryClient = getQueryClient();
  await queryClient.prefetchQuery(trpc.chatSession.list.queryOptions());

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
        <AppPageMain>{children}</AppPageMain>
        <Sidebar />
      </ChatSessionProvider>
    </HydrateClient>
  );
}
