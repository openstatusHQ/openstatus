import { notFound } from "next/navigation";

import { AppPage, AppPageMain } from "@/components/content/layout/app-page";
import {
  AppHeader,
  AppHeaderActions,
  AppHeaderContent,
} from "@/components/content/nav/app-header";
import { AppSidebarTrigger } from "@/components/nav/app-sidebar";
import {
  HydrateClient,
  fetchQueryOrNotFound,
  getQueryClient,
  trpc,
} from "@/lib/trpc/server";

import { Breadcrumb } from "./breadcrumb";
import { NavActions } from "./nav-actions";
import { Sidebar } from "./sidebar";
import { Tabs } from "./tabs";

export default async function Layout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const monitorId = Number.parseInt(id);
  if (Number.isNaN(monitorId)) notFound();
  const queryClient = getQueryClient();

  await Promise.all([
    fetchQueryOrNotFound(trpc.monitor.get.queryOptions({ id: monitorId })),
    // a missing monitor is the 404 the guarded fetch above renders
    queryClient.prefetchQuery(
      trpc.monitor.heartbeat.queryOptions(
        { id: monitorId },
        { meta: { expectNotFound: true } },
      ),
    ),
    queryClient.prefetchQuery(trpc.privateLocation.list.queryOptions()),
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
        <Tabs />
        <AppPageMain>
          {children}
          {/* every tab, logs and edit included: the header toggle keeps its place */}
          <Sidebar />
        </AppPageMain>
      </AppPage>
    </HydrateClient>
  );
}
