"use client";

import { NavTabs } from "@/components/content/nav/tabs";

import { ON_CALL_TABS } from "./constants";

export function Tabs() {
  // a bar with one tab is a second title
  if (ON_CALL_TABS.length < 2) return null;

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
