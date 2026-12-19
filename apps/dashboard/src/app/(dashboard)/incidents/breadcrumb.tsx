"use client";

import { Incident } from "@openstatus/icons";
import { useQuery } from "@tanstack/react-query";
import { useParams } from "next/navigation";

import { NavBreadcrumb } from "@/components/content/nav/breadcrumb";
import { useHydrated } from "@/hooks/use-hydrated";
import { useTRPC } from "@/lib/trpc/client";

export function Breadcrumb() {
  // the page below loads this after the layout streamed: client only
  const hydrated = useHydrated();
  const trpc = useTRPC();
  const params = useParams<{ id?: string }>();
  const id = params.id ? Number(params.id) : null;
  const { data: incident } = useQuery({
    ...trpc.incident.get.queryOptions({ id: id ?? 0 }),
    enabled: id !== null,
    retry: false,
  });

  if (id === null) {
    return (
      <NavBreadcrumb
        items={[{ type: "page", label: "Incidents", icon: Incident }]}
      />
    );
  }
  return (
    <NavBreadcrumb
      items={[
        {
          type: "link",
          label: "Incidents",
          icon: Incident,
          href: "/incidents",
        },
        {
          type: "page",
          label: (hydrated && incident?.title) || `Incident #${id}`,
        },
      ]}
    />
  );
}
