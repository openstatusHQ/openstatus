import { CommandMenu } from "@/components/command-menu/command-menu";
import { CommandMenuProvider } from "@/components/command-menu/provider";
import { DismissedNotesProvider } from "@/components/common/note/dismissible";
import { AppShell, AppShellCard } from "@/components/content/layout/app-page";
import { AppPanelProvider } from "@/components/content/layout/app-panel";
import { AppSidebar } from "@/components/nav/app-sidebar";
import { getDismissedNotes } from "@/lib/dismissed-notes";
import {
  LEFT_SIDEBAR_COOKIE,
  getAppPanelDefaultOpen,
  getSidebarDefaultOpen,
} from "@/lib/sidebar-cookie";
import { HydrateClient, getQueryClient, trpc } from "@/lib/trpc/server";

export default async function Layout({
  children,
}: {
  children: React.ReactNode;
}) {
  const [defaultOpen, panelDefaultOpen, dismissedNotes] = await Promise.all([
    getSidebarDefaultOpen(LEFT_SIDEBAR_COOKIE, true),
    getAppPanelDefaultOpen(),
    getDismissedNotes(),
  ]);

  return (
    <DismissedNotesProvider dismissed={dismissedNotes}>
      <HydrateSidebar>
        <AppShell defaultOpen={defaultOpen} cookieName={LEFT_SIDEBAR_COOKIE}>
          <AppPanelProvider defaultOpen={panelDefaultOpen}>
            <CommandMenuProvider>
              <AppSidebar />
              <CommandMenu />
              <AppShellCard>{children}</AppShellCard>
            </CommandMenuProvider>
          </AppPanelProvider>
        </AppShell>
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
