"use client";

import { Text } from "@openstatus/ui/components/custom/text";
import { useQuery } from "@tanstack/react-query";

import { SidebarNavBadge } from "@/components/content/nav/sidebar-nav";
import { NAV } from "@/config/nav";
import { useTRPC } from "@/lib/trpc/client";

import { NavGroupButton, NavGroupItem } from "./nav-group";

/** Sidebar item for drafts, with how many wait for a person. */
export function NavDraftsItem() {
  const trpc = useTRPC();
  // an agent or a teammate drafts from elsewhere: poll, no push to wait on
  const { data: count = 0 } = useQuery({
    ...trpc.draft.pendingCount.queryOptions(),
    refetchInterval: 60_000,
  });

  return (
    <NavGroupItem>
      <NavGroupButton item={NAV.drafts} />
      {count > 0 ? (
        <SidebarNavBadge data-slot="nav-group-badge">
          <Text aria-hidden="true">{count}</Text>
          <Text srOnly>
            {count === 1 ? "1 draft to review" : `${count} drafts to review`}
          </Text>
        </SidebarNavBadge>
      ) : null}
    </NavGroupItem>
  );
}
