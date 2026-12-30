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
  const id = sources && tab ? idOf(child) : undefined;
  const sourceId = tab?.value === "sources" ? id : undefined;
  const pathId = tab?.value === "escalation-paths" ? id : undefined;
  const trpc = useTRPC();
  const { data: source } = useQuery({
    ...trpc.alertSource.get.queryOptions({ id: sourceId ?? 0 }),
    enabled: sourceId !== undefined,
    retry: false,
  });
  const { data: path } = useQuery({
    ...trpc.escalationPath.get.queryOptions({ id: pathId ?? 0 }),
    enabled: pathId !== undefined,
    retry: false,
  });

  if (tab && id !== undefined) {
    const name = sourceId !== undefined ? source?.name : path?.name;
    const fallback =
      sourceId !== undefined ? `Source #${id}` : `Escalation path #${id}`;
    return (
      <NavBreadcrumb
        items={[
          { type: "link", label: NAV.onCall.label, href: NAV.onCall.href },
          { type: "link", label: tab.label, href: `/on-call/${tab.value}` },
          { type: "page", label: (hydrated && name) || fallback },
        ]}
      />
    );
  }
  // on a tab the trail is the section alone: the tabs below name the view
  return <NavBreadcrumb items={[{ type: "page", label: NAV.onCall.label }]} />;
}
