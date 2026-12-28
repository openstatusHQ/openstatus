"use client";

import { useQuery } from "@tanstack/react-query";
import { usePathname } from "next/navigation";

import { NavBreadcrumb } from "@/components/content/nav/breadcrumb";
import { NAV } from "@/config/nav";
import { useHydrated } from "@/hooks/use-hydrated";
import { useTRPC } from "@/lib/trpc/client";

import { ON_CALL_TABS } from "./constants";

function idOf(segment: string | undefined) {
  const id = Number(segment);
  return Number.isInteger(id) && id > 0 ? id : undefined;
}

export function Breadcrumb({ sources = false }: { sources?: boolean }) {
  // the page below loads this after the layout streamed: client only
  const hydrated = useHydrated();
  const pathname = usePathname();
  const [, , segment = "", child] = pathname.split("/");
  const tab = ON_CALL_TABS.find((t) => t.value === segment);
  const sourceId =
    sources && tab?.value === "sources" ? idOf(child) : undefined;
  const trpc = useTRPC();
  const { data: source } = useQuery({
    ...trpc.alertSource.get.queryOptions({ id: sourceId ?? 0 }),
    enabled: sourceId !== undefined,
    retry: false,
  });

  if (tab && sourceId !== undefined) {
    return (
      <NavBreadcrumb
        items={[
          { type: "link", label: NAV.onCall.label, href: NAV.onCall.href },
          { type: "link", label: tab.label, href: `/on-call/${tab.value}` },
          {
            type: "page",
            label: (hydrated && source?.name) || `Source #${sourceId}`,
          },
        ]}
      />
    );
  }
  // on a tab the trail is the section alone: the tabs below name the view
  return <NavBreadcrumb items={[{ type: "page", label: NAV.onCall.label }]} />;
}
