import { AppPage, AppPageMain } from "@/components/content/layout/app-page";
import {
  AppHeader,
  AppHeaderActions,
  AppHeaderContent,
} from "@/components/content/nav/app-header";
import { NavBreadcrumb } from "@/components/content/nav/breadcrumb";
import { AppSidebarTrigger } from "@/components/nav/app-sidebar";

import { NavActions } from "./nav-actions";

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <AppPage>
      <AppHeader>
        <AppHeaderContent>
          <AppSidebarTrigger />
          <NavBreadcrumb items={[{ type: "page", label: "Settings" }]} />
        </AppHeaderContent>
        <AppHeaderActions>
          <NavActions />
        </AppHeaderActions>
      </AppHeader>
      <AppPageMain>{children}</AppPageMain>
    </AppPage>
  );
}
