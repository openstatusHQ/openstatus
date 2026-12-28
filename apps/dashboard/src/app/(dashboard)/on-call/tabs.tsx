"use client";

import { NavTabs } from "@/components/content/nav/tabs";

import { ON_CALL_TABS } from "./constants";

export function Tabs() {
  return (
    <NavTabs
      items={ON_CALL_TABS.map(({ value, label }) => ({
        value,
        label,
        href: `/on-call/${value}`,
      }))}
    />
  );
}
