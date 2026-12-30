import { Breadcrumb } from "@/app/(dashboard)/settings/breadcrumb";
import { Tabs } from "@/app/(dashboard)/settings/tabs";
import { AppPage, AppPageMain } from "@/components/content/layout/app-page";
import {
  AppHeader,
  AppHeaderActions,
  AppHeaderContent,
} from "@/components/content/nav/app-header";
import { AppSidebarTrigger } from "@/components/nav/app-sidebar";
import { HydrateClient } from "@/lib/trpc/server";

import { NavActions } from "./nav-actions";

export default function Layout({ children }: { children: React.ReactNode }) {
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
        <AppPageMain>{children}</AppPageMain>
      </AppPage>
    </HydrateClient>
  );
}
