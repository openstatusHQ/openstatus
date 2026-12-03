"use client";

import { useCookieState } from "@openstatus/ui/hooks/use-cookie-state";
import { useQuery } from "@tanstack/react-query";

import { TRIAL_BANNER_DAYS } from "@/lib/trial";
import { useTRPC } from "@/lib/trpc/client";

import { NavBannerChecklist, useChecklistItems } from "./nav-banner-checklist";
import { NavBannerTrial } from "./nav-banner-trial";
import { NavBannerUpgrade } from "./nav-banner-upgrade";

const EXPIRES_IN = 7 * 24 * 60 * 60 * 1000; // in 7 days
const TRIAL_REFETCH_MS = 60 * 60 * 1000;

export function NavBanner() {
  const trpc = useTRPC();
  const { data: workspace } = useQuery({
    ...trpc.workspace.get.queryOptions(),
    // `trialDaysLeft` is computed server-side, so a sidebar left open would
    // otherwise keep yesterday's count and miss the banner threshold.
    refetchInterval: (query) =>
      query.state.data?.trialDaysLeft != null ? TRIAL_REFETCH_MS : false,
  });
  const { data: card, isError: cardUnknown } = useQuery({
    ...trpc.stripeRouter.getPaymentMethod.queryOptions(),
    enabled: workspace?.trialDaysLeft != null,
  });
  const checklistItems = useChecklistItems();
  const [openChecklist, setOpenChecklist] = useCookieState<"true" | "false">(
    "sidebar_banner_checklist",
    "true",
    { expires: EXPIRES_IN },
  );
  const [openUpgrade, setOpenUpgrade] = useCookieState<"true" | "false">(
    "sidebar_banner_upgrade",
    "true",
    { expires: EXPIRES_IN },
  );
  const [openTrial, setOpenTrial] = useCookieState<"true" | "false">(
    "sidebar_banner_trial",
    "true",
    { expires: EXPIRES_IN },
  );

  if (!workspace) return null;

  const trialDaysLeft = workspace.trialDaysLeft;
  // With a card on file the trial converts by itself; nothing left to warn about.
  if (
    openTrial === "true" &&
    workspace.trialEndsAt &&
    trialDaysLeft !== null &&
    trialDaysLeft <= TRIAL_BANNER_DAYS &&
    (card === null || cardUnknown)
  ) {
    return (
      <NavBannerTrial
        workspaceSlug={workspace.slug}
        trialEndsAt={workspace.trialEndsAt}
        handleClose={() => setOpenTrial("false")}
      />
    );
  }

  if (openChecklist === "true") {
    // Wait for the counts so the upgrade banner doesn't flash in first.
    if (!checklistItems) return null;
    if (checklistItems.some((i) => !i.checked)) {
      return (
        <NavBannerChecklist
          items={checklistItems}
          handleClose={() => setOpenChecklist("false")}
        />
      );
    }
  }

  if (openUpgrade === "true" && workspace.plan === "free") {
    return <NavBannerUpgrade handleClose={() => setOpenUpgrade("false")} />;
  }

  return null;
}
