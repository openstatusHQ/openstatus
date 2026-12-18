"use client";

import { Monitor } from "@openstatus/icons";
import { useQuery } from "@tanstack/react-query";
import { useParams } from "next/navigation";

import { NavBreadcrumb } from "@/components/content/nav/breadcrumb";
import { useTRPC } from "@/lib/trpc/client";

export function Breadcrumb() {
  const { id } = useParams<{ id: string }>();
  const trpc = useTRPC();
  const { data: monitor } = useQuery(
    trpc.monitor.get.queryOptions({ id: Number.parseInt(id) }),
  );

  if (!monitor) return null;

  return (
    <NavBreadcrumb
      items={[
        { type: "link", label: "Monitors", href: "/monitors", icon: Monitor },
        // the trail ends at the monitor: the tabs below name the view
        { type: "page", label: monitor.name },
      ]}
    />
  );
}
