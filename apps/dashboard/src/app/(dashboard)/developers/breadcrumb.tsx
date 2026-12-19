"use client";

import { Code } from "@openstatus/icons";
import { useQuery } from "@tanstack/react-query";
import { usePathname } from "next/navigation";

import { NavBreadcrumb } from "@/components/content/nav/breadcrumb";
import { useHydrated } from "@/hooks/use-hydrated";
import { useTRPC } from "@/lib/trpc/client";

import { DEVELOPER_TABS } from "./constants";

export function Breadcrumb() {
  // the page below loads this after the layout streamed: client only
  const hydrated = useHydrated();
  const pathname = usePathname();
  const [, , segment = "", child] = pathname.split("/");
  const currentTab = DEVELOPER_TABS.find((tab) => tab.value === segment);
  const childId = segment === "webhooks" && child ? Number(child) : undefined;
  const endpointId =
    childId !== undefined && Number.isInteger(childId) && childId > 0
      ? childId
      : undefined;
  const trpc = useTRPC();
  const { data: endpoints } = useQuery({
    ...trpc.webhookEndpoint.list.queryOptions(),
    enabled: endpointId !== undefined,
  });

  const endpoint = hydrated
    ? endpoints?.find((e) => e.id === endpointId)
    : undefined;

  return (
    <NavBreadcrumb
      // on a tab the trail is the section alone: the tabs below name the view
      items={
        currentTab && endpointId !== undefined
          ? [
              {
                type: "link",
                label: "Developers",
                href: "/developers/api-keys",
                icon: Code,
              },
              {
                type: "link",
                label: currentTab.label,
                href: "/developers/webhooks",
                icon: currentTab.icon,
              },
              {
                type: "page",
                // the description is the endpoint's name; the URL stands in
                label: endpoint
                  ? endpoint.description ||
                    endpoint.url.replace(/^https:\/\//i, "")
                  : `Endpoint ${child}`,
              },
            ]
          : [{ type: "page", label: "Developers", icon: Code }]
      }
    />
  );
}
