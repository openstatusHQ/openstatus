"use client";

import { useQuery } from "@tanstack/react-query";

import { NAV } from "@/config/nav";
import { useTRPC } from "@/lib/trpc/client";

import { NavGroupDefaultItem } from "./nav-group";

/** On-call sidebar item: drops the "Soon" badge once the workspace has the feature. */
export function NavOnCallItem() {
  const trpc = useTRPC();
  const { data: workspace } = useQuery(trpc.workspace.get.queryOptions());
  const live = workspace?.features.includes("alerts") ?? false;
  return (
    <NavGroupDefaultItem
      item={live ? { ...NAV.onCall, badge: undefined } : NAV.onCall}
    />
  );
}
