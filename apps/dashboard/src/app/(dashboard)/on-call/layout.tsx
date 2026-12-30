import { AppPage, AppPageMain } from "@/components/content/layout/app-page";
import {
  AppHeader,
  AppHeaderActions,
  AppHeaderContent,
} from "@/components/content/nav/app-header";
import { AppSidebarTrigger } from "@/components/nav/app-sidebar";
import { HydrateClient, getQueryClient, trpc } from "@/lib/trpc/server";

import { Breadcrumb } from "./breadcrumb";
import { OnCallComingSoon } from "./coming-soon";
import { NavActions } from "./nav-actions";
import { Tabs } from "./tabs";

export default async function Layout({
  children,
}: {
  children: React.ReactNode;
}) {
  const workspace = await getQueryClient().fetchQuery(
    trpc.workspace.get.queryOptions(),
  );

  if (workspace.features.includes("alerts")) {
    return (
      <AppPage>
        <AppHeader>
          <AppHeaderContent>
            <AppSidebarTrigger />
            <Breadcrumb sources />
          </AppHeaderContent>
          <AppHeaderActions>
            <NavActions />
          </AppHeaderActions>
        </AppHeader>
        <Tabs />
        <AppPageMain>{children}</AppPageMain>
      </AppPage>
    );
  }

  return (
    <HydrateClient>
      <AppHeader>
        <AppHeaderContent>
          <AppSidebarTrigger />
          <Breadcrumb />
        </AppHeaderContent>
        <AppHeaderActions>
          <NavActions />
        </AppHeaderActions>
      </AppHeader>
      {/* Feature off: every on-call subroute shows Coming Soon, never its page. */}
      <AppPageMain>
        <OnCallComingSoon />
      </AppPageMain>
    </HydrateClient>
  );
}
