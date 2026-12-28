"use client";

import { useCookieState } from "@openstatus/ui/hooks/use-cookie-state";
import { useQuery } from "@tanstack/react-query";

import { TRIAL_BANNER_DAYS } from "@/lib/trial";
import { useTRPC } from "@/lib/trpc/client";

import { NavBannerChecklist, useChecklistItems } from "./nav-banner-checklist";
import { NavBannerRestore } from "./nav-banner-restore";
import { NavBannerTrial } from "./nav-banner-trial";
import { NavBannerUpgrade } from "./nav-banner-upgrade";

const EXPIRES_IN = 7 * 24 * 60 * 60 * 1000; // in 7 days
const COUNTDOWN_REFETCH_MS = 60 * 60 * 1000;

export function NavBanner() {
  const trpc = useTRPC();
  const { data: workspace } = useQuery({
    ...trpc.workspace.get.queryOptions(),
    // Days left are computed server-side, so a sidebar left open would
    // otherwise keep yesterday's count and miss the banner threshold.
    refetchInterval: ({ state: { data } }) =>
      data?.trialDaysLeft != null || data?.downgrade
        ? COUNTDOWN_REFETCH_MS
        : false,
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
  const [openRestore, setOpenRestore] = useCookieState<"true" | "false">(
    "sidebar_banner_restore",
    "true",
    { expires: EXPIRES_IN },
  );

  if (!workspace) return null;

  if (openRestore === "true" && workspace.downgrade) {
    return (
      <NavBannerRestore
        daysLeft={workspace.downgrade.daysLeft}
        handleClose={() => setOpenRestore("false")}
      />
    );
  }

  const trialDaysLeft = workspace.trialDaysLeft;
  if (
    openTrial === "true" &&
    trialDaysLeft !== null &&
    trialDaysLeft <= TRIAL_BANNER_DAYS
  ) {
    return (
      <NavBannerTrial
        workspaceSlug={workspace.slug}
        daysLeft={trialDaysLeft}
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
