import { AppPage, AppPageMain } from "@/components/content/layout/app-page";
import {
  AppHeader,
  AppHeaderActions,
  AppHeaderContent,
} from "@/components/content/nav/app-header";
import { AppSidebarTrigger } from "@/components/nav/app-sidebar";
import { HydrateClient, getQueryClient, trpc } from "@/lib/trpc/server";

import { Breadcrumb } from "./breadcrumb";
import { NavActions } from "./nav-actions";

export default async function Layout({
  children,
}: {
  children: React.ReactNode;
}) {
  const queryClient = getQueryClient();

  await Promise.all([
    queryClient.prefetchQuery(trpc.monitorIncident.list.queryOptions()),
    queryClient.prefetchQuery(trpc.statusReport.list.queryOptions({})),
    queryClient.prefetchQuery(trpc.maintenance.list.queryOptions()),
    queryClient.prefetchQuery(
      trpc.incident.list.queryOptions({ status: ["open", "mitigated"] }),
    ),
    queryClient.prefetchQuery(
      trpc.incident.list.queryOptions({ status: ["resolved", "canceled"] }),
    ),
  ]);

  return (
    <HydrateClient>
      <AppPage>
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
      </AppPage>
    </HydrateClient>
  );
}
