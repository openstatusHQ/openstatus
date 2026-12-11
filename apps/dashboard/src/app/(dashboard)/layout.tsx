import {
  SidebarInset,
  SidebarProvider,
} from "@openstatus/ui/components/ui/sidebar";

import { CommandMenu } from "@/components/command-menu/command-menu";
import { CommandMenuProvider } from "@/components/command-menu/provider";
import { DismissedNotesProvider } from "@/components/common/note/dismissible";
import { AppSidebar } from "@/components/nav/app-sidebar";
import { getDismissedNotes } from "@/lib/dismissed-notes";
import {
  LEFT_SIDEBAR_COOKIE,
  getSidebarDefaultOpen,
} from "@/lib/sidebar-cookie";
import { HydrateClient, getQueryClient, trpc } from "@/lib/trpc/server";

export default async function Layout({
  children,
}: {
  children: React.ReactNode;
}) {
  const defaultOpen = await getSidebarDefaultOpen(LEFT_SIDEBAR_COOKIE, true);
  const dismissedNotes = await getDismissedNotes();

  return (
    <DismissedNotesProvider dismissed={dismissedNotes}>
      <HydrateSidebar>
        <SidebarProvider
          defaultOpen={defaultOpen}
          cookieName={LEFT_SIDEBAR_COOKIE}
        >
          <CommandMenuProvider>
            <AppSidebar />
            <CommandMenu />
            <SidebarInset>{children}</SidebarInset>
          </CommandMenuProvider>
        </SidebarProvider>
      </HydrateSidebar>
    </DismissedNotesProvider>
  );
}

async function HydrateSidebar({ children }: { children: React.ReactNode }) {
  const queryClient = getQueryClient();
  await Promise.all([
    queryClient.prefetchQuery(trpc.page.list.queryOptions()),
    queryClient.prefetchQuery(trpc.monitor.list.queryOptions()),
    queryClient.prefetchQuery(trpc.notification.list.queryOptions()),
    queryClient.prefetchQuery(trpc.workspace.get.queryOptions()),
    queryClient.prefetchQuery(trpc.workspace.list.queryOptions()),
    queryClient.prefetchQuery(trpc.user.get.queryOptions()),
  ]);

  return <HydrateClient>{children}</HydrateClient>;
}
