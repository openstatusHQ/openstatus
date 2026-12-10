"use client";

import { useQuery } from "@tanstack/react-query";

import { NavTabs } from "@/components/content/nav/tabs";
import { NAV } from "@/config/nav";
import { SETTINGS_TABS } from "@/config/settings";
import { useTRPC } from "@/lib/trpc/client";

export function Tabs() {
  const trpc = useTRPC();
  const { data: workspace } = useQuery(trpc.workspace.get.queryOptions());
  const slaEnabled = workspace?.features.includes("sla-policy") ?? false;

  return (
    <NavTabs
      items={[
        ...SETTINGS_TABS.map(({ value, label, icon, href }) => ({
          value,
          label,
          icon,
          href,
        })),
        // behind the feature flag, so not part of SETTINGS_TABS
        ...(slaEnabled
          ? [
              {
                value: "policies",
                label: NAV.policies.label,
                icon: NAV.policies.icon,
                href: NAV.policies.href,
              },
            ]
          : []),
      ]}
    />
  );
}
