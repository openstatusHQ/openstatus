"use client";

import { useState } from "react";

import {
  SidebarBannerButton,
  SidebarBannerItem,
} from "@/components/content/nav/sidebar-nav";
import { UpgradeDialog } from "@/components/dialogs/upgrade";

export function NavBannerUpgradeAction({
  trialEligible,
}: {
  trialEligible: boolean;
}) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <SidebarBannerItem look="action">
        <SidebarBannerButton onClick={() => setOpen(true)}>
          {trialEligible ? "Start trial" : "Upgrade"}
        </SidebarBannerButton>
      </SidebarBannerItem>
      {trialEligible ? (
        <SidebarBannerItem look="footnote">
          No credit card needed
        </SidebarBannerItem>
      ) : null}
      <UpgradeDialog open={open} onOpenChange={setOpen} />
    </>
  );
}
