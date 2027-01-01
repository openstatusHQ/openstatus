"use client";

import { useQuery } from "@tanstack/react-query";
import { usePathname } from "next/navigation";

import { NavBreadcrumb } from "@/components/content/nav/breadcrumb";
import { NAV } from "@/config/nav";
import { draftVerbLabel } from "@/data/drafts.client";
import { useHydrated } from "@/hooks/use-hydrated";
import { useTRPC } from "@/lib/trpc/client";

export function Breadcrumb() {
  // the page below loads this after the layout streamed: client only
  const hydrated = useHydrated();
  const id = Number(usePathname().split("/")[2]);
  const onDraft = Number.isInteger(id) && id > 0;
  const trpc = useTRPC();
  const { data: draft } = useQuery({
    ...trpc.draft.get.queryOptions({ id }),
    enabled: onDraft,
  });

  return (
    <NavBreadcrumb
      items={
        onDraft
          ? [
              { type: "link", label: NAV.drafts.label, href: NAV.drafts.href },
              {
                type: "page",
                label:
                  (hydrated &&
                    draft &&
                    (draft.summary?.title ?? draftVerbLabel(draft.verb))) ||
                  `Draft ${id}`,
              },
            ]
          : [{ type: "page", label: NAV.drafts.label }]
      }
    />
  );
}
