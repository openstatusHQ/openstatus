"use client";

import { NavTabs } from "@/components/content/nav/tabs";

import { AGENT_TABS } from "./constants";

export function Tabs() {
  return (
    <NavTabs
      items={AGENT_TABS.map(({ value, label }) => ({
        value,
        label,
        href: `/agents/${value}`,
      }))}
    />
  );
}
