"use client";

import { TRIAL_DAYS } from "@openstatus/api/src/router/stripe/trial-config";
import { allPlans } from "@openstatus/db/src/schema/plan/config";
import { Clock, Globe, Notification, Team } from "@openstatus/icons";
import { SlackIcon } from "@openstatus/icons/brand";
import { Icon } from "@openstatus/ui/components/custom/icon";
import { Text } from "@openstatus/ui/components/custom/text";
import { SidebarMenu } from "@openstatus/ui/components/ui/sidebar";
import { useQuery } from "@tanstack/react-query";

import {
  SidebarBanner,
  SidebarBannerHeader,
  SidebarBannerItem,
} from "@/components/content/nav/sidebar-nav";
import { useTRPC } from "@/lib/trpc/client";

import { NavBannerUpgradeAction } from "./nav-banner-upgrade-action";

const plan = allPlans.starter;

const features = [
  {
    icon: Clock,
    title: `1 min checks, ${plan.limits.monitors} monitors`,
  },
  { icon: Globe, title: "Custom domain & subscribers" },
  { icon: Team, title: "Unlimited team members" },
  { icon: SlackIcon, title: "Slack integration" },
  { icon: Notification, title: "PagerDuty, Opsgenie & WhatsApp" },
];

export function NavBannerUpgrade({ handleClose }: { handleClose: () => void }) {
  const trpc = useTRPC();
  const { data: workspace } = useQuery(trpc.workspace.get.queryOptions());

  if (!workspace) return null;

  return (
    <SidebarBanner>
      <SidebarBannerHeader onClose={handleClose}>
        {workspace.trial.eligible
          ? `Try ${plan.title} free for ${TRIAL_DAYS} days`
          : `Upgrade to ${plan.title}`}
      </SidebarBannerHeader>
      <SidebarMenu>
        {features.map((feature) => (
          <SidebarBannerItem key={feature.title}>
            <Icon icon={feature.icon} size="3" tone="muted" />
            <Text>{feature.title}</Text>
          </SidebarBannerItem>
        ))}
        <NavBannerUpgradeAction trialEligible={workspace.trial.eligible} />
      </SidebarMenu>
    </SidebarBanner>
  );
}
