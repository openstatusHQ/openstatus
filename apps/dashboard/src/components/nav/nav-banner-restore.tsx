"use client";

import { SidebarMenu } from "@openstatus/ui/components/ui/sidebar";

import {
  SidebarBanner,
  SidebarBannerHeader,
  SidebarBannerItem,
} from "@/components/content/nav/sidebar-nav";

import { NavBannerUpgradeAction } from "./nav-banner-upgrade-action";

export function NavBannerRestore({
  daysLeft,
  handleClose,
}: {
  daysLeft: number;
  handleClose: () => void;
}) {
  return (
    <SidebarBanner>
      <SidebarBannerHeader
        onClose={handleClose}
        closeLabel="Dismiss restore banner"
      >
        {daysLeft === 1 ? "1 day" : `${daysLeft} days`} left to restore
      </SidebarBannerHeader>
      <SidebarMenu>
        <SidebarBannerItem look="text">
          Subscribe again to get your paid setup back. After that, what the free
          plan cannot hold is deleted for good.
        </SidebarBannerItem>
        <NavBannerUpgradeAction trialEligible={false} label="Choose a plan" />
      </SidebarMenu>
    </SidebarBanner>
  );
}
