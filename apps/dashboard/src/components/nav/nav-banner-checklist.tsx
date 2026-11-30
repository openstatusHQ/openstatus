"use client";

import { ArrowUpRight, Check, Copy, Pending, Success } from "@openstatus/icons";
import { Icon } from "@openstatus/ui/components/custom/icon";
import { Text } from "@openstatus/ui/components/custom/text";
import { SidebarMenu } from "@openstatus/ui/components/ui/sidebar";
import { useQuery } from "@tanstack/react-query";

import { Link } from "@/components/common/link/link";
import {
  SidebarBanner,
  SidebarBannerAction,
  SidebarBannerBullet,
  SidebarBannerHeader,
  SidebarBannerItem,
  SidebarBannerLink,
} from "@/components/content/nav/sidebar-nav";
import { useCopyAgentPrompt } from "@/hooks/use-copy-agent-prompt";
import { useTRPC } from "@/lib/trpc/client";

import { NavBannerUpgradeAction } from "./nav-banner-upgrade-action";

export function useChecklistItems() {
  const trpc = useTRPC();
  const { data: usage } = useQuery(trpc.workspace.usage.queryOptions());
  const { data: pages } = useQuery(trpc.page.list.queryOptions());

  // Undefined until the counts land — every item would read as unchecked and
  // the banner would flash "0/5" before correcting itself.
  if (!usage) return undefined;

  const onlyPage = pages?.length === 1 ? pages[0] : undefined;

  const hasMonitors = usage.monitors > 0;
  const hasStatusPages = usage.pages > 0;
  const hasPageComponents = usage.pageComponents > 0;
  const hasNotifications = usage.notifications > 0;
  const hasStatusReports = usage.statusReports > 0;

  const items = [
    {
      title: "Create Monitor",
      checked: hasMonitors,
      href: "/monitors/create",
    },
    {
      title: "Create Status Page",
      checked: hasStatusPages,
      href: "/status-pages/create",
    },
    {
      title: "Add Page Components",
      checked: hasPageComponents,
      href: onlyPage
        ? `/status-pages/${onlyPage.id}/components`
        : "/status-pages",
    },
    {
      title: "Create Status Report",
      checked: hasStatusReports,
      href: onlyPage
        ? `/status-pages/${onlyPage.id}/status-reports`
        : "/status-pages",
    },
    {
      title: "Create Notification",
      checked: hasNotifications,
      href: "/notifications",
    },
  ];

  return items;
}

export function NavBannerChecklist({
  items,
  handleClose,
}: {
  items: NonNullable<ReturnType<typeof useChecklistItems>>;
  handleClose: () => void;
}) {
  const trpc = useTRPC();
  const { data: workspace } = useQuery(trpc.workspace.get.queryOptions());
  const { copyPrompt, isCopied } = useCopyAgentPrompt("setup", "checklist");

  return (
    <SidebarBanner>
      <SidebarBannerHeader onClose={handleClose}>
        Getting Started ({items.filter((i) => i.checked).length}/{items.length})
      </SidebarBannerHeader>
      <SidebarMenu>
        {items.map((item) => (
          <SidebarBannerItem key={item.title}>
            {item.checked ? (
              <>
                <Icon icon={Success} size="3" tone="success" />
                <Text>{item.title}</Text>
              </>
            ) : (
              <>
                <SidebarBannerBullet icon={Pending} />
                <Link href={item.href}>{item.title}</Link>
              </>
            )}
          </SidebarBannerItem>
        ))}
        <SidebarBannerItem>
          <SidebarBannerBullet icon={ArrowUpRight} />
          <SidebarBannerLink
            href="https://www.openstatus.dev/docs"
            target="_blank"
            rel="noopener noreferrer"
          >
            Read the Docs
          </SidebarBannerLink>
        </SidebarBannerItem>
        <SidebarBannerItem>
          <SidebarBannerBullet icon={isCopied ? Check : Copy} />
          <SidebarBannerAction onClick={copyPrompt}>
            Copy prompt for your agent
          </SidebarBannerAction>
        </SidebarBannerItem>
        {workspace?.plan === "free" ? (
          <NavBannerUpgradeAction trialEligible={workspace.trial.eligible} />
        ) : null}
      </SidebarMenu>
    </SidebarBanner>
  );
}
