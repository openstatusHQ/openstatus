"use client";

import { playbookDefaultTitle } from "@openstatus/db/src/schema/playbooks/constants";
import { Agent } from "@openstatus/icons";
import { useQuery } from "@tanstack/react-query";
import { usePathname } from "next/navigation";

import { NavBreadcrumb } from "@/components/content/nav/breadcrumb";
import { useTRPC } from "@/lib/trpc/client";

import { AGENT_TABS } from "./constants";

export function Breadcrumb() {
  const pathname = usePathname();
  const [, , segment = "", child] = pathname.split("/");
  const currentTab = AGENT_TABS.find((tab) => tab.value === segment);
  const slug = segment === "playbooks" ? child : undefined;
  const trpc = useTRPC();
  const { data: playbooks } = useQuery({
    ...trpc.playbook.list.queryOptions(),
    enabled: slug !== undefined,
  });

  return (
    <NavBreadcrumb
      // on a tab the trail is the section alone: the tabs below name the view
      items={
        currentTab && slug
          ? [
              {
                type: "link",
                label: "Agents",
                href: "/agents/slack",
                icon: Agent,
              },
              {
                type: "link",
                label: currentTab.label,
                href: "/agents/playbooks",
                icon: currentTab.icon,
              },
              {
                type: "page",
                label:
                  playbooks?.find((p) => p.slug === slug)?.title ??
                  playbookDefaultTitle(slug),
              },
            ]
          : [{ type: "page", label: "Agents", icon: Agent }]
      }
    />
  );
}
