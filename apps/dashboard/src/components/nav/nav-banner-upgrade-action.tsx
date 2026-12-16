"use client";

import { useState } from "react";

import {
  SidebarBannerButton,
  SidebarBannerItem,
} from "@/components/content/nav/sidebar-nav";
import { UpgradeDialog } from "@/components/dialogs/upgrade";

export function NavBannerUpgradeAction({
  trialEligible,
  label = trialEligible ? "Start trial" : "Upgrade",
}: {
  trialEligible: boolean;
  label?: string;
}) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <SidebarBannerItem look="action">
        <SidebarBannerButton onClick={() => setOpen(true)}>
          {label}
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
