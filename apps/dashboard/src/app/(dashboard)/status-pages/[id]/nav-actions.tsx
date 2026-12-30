"use client";

import { Globe } from "@openstatus/icons";
import { useQuery } from "@tanstack/react-query";
import { useParams, useRouter } from "next/navigation";
import { toast } from "sonner";

import {
  AppPageAction,
  AppPageActions,
} from "@/components/content/layout/app-page";
import { QuickActions } from "@/components/dropdowns/quick-actions";
import { NavFeedback } from "@/components/nav/nav-feedback";
import { getActions, getPageUrl } from "@/data/status-pages.client";
import { useTRPC } from "@/lib/trpc/client";

export function NavActions() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const trpc = useTRPC();

  const { data: statusPage } = useQuery(
    trpc.page.get.queryOptions({ id: Number.parseInt(id) }),
  );

  const actions = getActions({
    edit: () => router.push(`/status-pages/${id}/edit`),
    "copy-id": async () => {
      await navigator.clipboard.writeText(id);
      toast.success("Status page ID copied to clipboard");
    },
  });

  if (!statusPage) return null;

  return (
    <AppPageActions>
      <NavFeedback />
      <AppPageAction
        label="View page"
        icon={Globe}
        href={getPageUrl(statusPage)}
      />
      {/* no delete up here: on a nested page the bar belongs to the parent */}
      <QuickActions actions={actions} aria-label="Status page actions" />
    </AppPageActions>
  );
}
