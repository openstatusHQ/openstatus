"use client";

import { useQuery } from "@tanstack/react-query";

import { NavTabs } from "@/components/content/nav/tabs";
import { useTRPC } from "@/lib/trpc/client";

import { DEVELOPER_TABS } from "./constants";

export function Tabs() {
  const trpc = useTRPC();
  const { data: workspace } = useQuery(trpc.workspace.get.queryOptions());

  return (
    <NavTabs
      items={DEVELOPER_TABS.filter(
        (tab) => !tab.feature || workspace?.features.includes(tab.feature),
      ).map((tab) => ({
        ...tab,
        href: `/developers/${tab.value}`,
      }))}
    />
  );
}
