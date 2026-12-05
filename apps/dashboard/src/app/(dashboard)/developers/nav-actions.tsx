"use client";

import { Docs } from "@openstatus/icons";
import { usePathname } from "next/navigation";

import {
  AppPageAction,
  AppPageActions,
} from "@/components/content/layout/app-page";
import { NavFeedback } from "@/components/nav/nav-feedback";

import { DEVELOPER_TABS } from "./constants";

export function NavActions() {
  const pathname = usePathname();
  const segment = pathname.split("/").pop() ?? "";
  const currentTab = DEVELOPER_TABS.find((tab) => tab.value === segment);
  const docs = currentTab?.docs ?? "https://www.openstatus.dev/docs";

  return (
    <AppPageActions>
      <NavFeedback />
      <AppPageAction label="View Documentation" icon={Docs} href={docs} />
    </AppPageActions>
  );
}
