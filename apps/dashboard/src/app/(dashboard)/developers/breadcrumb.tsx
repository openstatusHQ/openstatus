"use client";

import { Code } from "@openstatus/icons";
import { useQuery } from "@tanstack/react-query";
import { usePathname } from "next/navigation";

import { NavBreadcrumb } from "@/components/content/nav/breadcrumb";
import { useTRPC } from "@/lib/trpc/client";

import { DEVELOPER_TABS } from "./constants";

export function Breadcrumb() {
  const pathname = usePathname();
  const [, , segment = "", child] = pathname.split("/");
  const currentTab = DEVELOPER_TABS.find((tab) => tab.value === segment);
  const endpointId =
    segment === "webhooks" && child ? Number(child) : undefined;
  const trpc = useTRPC();
  const { data: workspace } = useQuery(trpc.workspace.get.queryOptions());
  const { data: endpoints } = useQuery({
    ...trpc.webhookEndpoint.list.queryOptions(),
    enabled:
      endpointId !== undefined &&
      workspace?.features.includes("webhook-events") === true,
  });

  return (
    <NavBreadcrumb
      items={[
        {
          type: "link",
          label: "Developers",
          href: "/developers/api-keys",
          icon: Code,
        },
        ...(currentTab && endpointId !== undefined
          ? [
              {
                type: "link" as const,
                label: currentTab.label,
                href: "/developers/webhooks",
                icon: currentTab.icon,
              },
              {
                type: "page" as const,
                label:
                  endpoints
                    ?.find((e) => e.id === endpointId)
                    ?.url.replace(/^https:\/\//, "") ?? `Endpoint ${child}`,
              },
            ]
          : currentTab
            ? [
                {
                  type: "page" as const,
                  label: currentTab.label,
                  icon: currentTab.icon,
                },
              ]
            : []),
      ]}
    />
  );
}
