"use client";

import { SidebarLeft } from "@openstatus/icons";
import { Text } from "@openstatus/ui/components/custom/text";
import { Kbd, KbdGroup } from "@openstatus/ui/components/ui/kbd";
import { type Sidebar, useSidebar } from "@openstatus/ui/components/ui/sidebar";
import {
  Tooltip,
  TooltipProvider,
  TooltipTrigger,
} from "@openstatus/ui/components/ui/tooltip";
import * as React from "react";

import { TooltipContentShortcut } from "@/components/common/overlay/tooltip-shortcut";
import {
  SidebarBannerSlot,
  SidebarBar,
  SidebarContentFlush,
  SidebarFrame,
  SidebarToggleButton,
} from "@/components/content/nav/sidebar-nav";
import { NavGroup, NavGroupDefaultItem } from "@/components/nav/nav-group";
import { NavMonitorsItem } from "@/components/nav/nav-monitors";
import { NavOnCallItem } from "@/components/nav/nav-oncall";
import { NavSearch } from "@/components/nav/nav-search";
import { NavStatusPagesItem } from "@/components/nav/nav-status-pages";
import { NavUser } from "@/components/nav/nav-user";
import { WorkspaceSwitcher } from "@/components/nav/workspace-switcher";
import { NAV, NAV_GROUPS, type NavItem } from "@/config/nav";

import { NavBanner } from "./nav-banner";
import { NavHelp } from "./nav-help";

const SIDEBAR_KEYBOARD_SHORTCUT = "[";

// items that peek at their entities on hover; the rest render from config
const PEEK_ITEMS = new Map<NavItem, React.ComponentType>([
  [NAV.monitors, NavMonitorsItem],
  [NAV.statusPages, NavStatusPagesItem],
  // badge depends on the workspace feature flag
  [NAV.onCall, NavOnCallItem],
]);

export function AppSidebar(
  props: Omit<React.ComponentProps<typeof Sidebar>, "collapsible" | "variant">,
) {
  useSidebarShortcut();
  return (
    <SidebarFrame {...props}>
      <SidebarBar edge="top">
        <SidebarToggle placement="nav" />
        <WorkspaceSwitcher />
      </SidebarBar>
      <SidebarContentFlush>
        <NavGroup>
          <NavSearch />
          <NavGroupDefaultItem item={NAV.overview} />
          <NavGroupDefaultItem item={NAV.chat} />
        </NavGroup>
        {NAV_GROUPS.map((group) => (
          <NavGroup
            key={group.label ?? group.items[0].href}
            label={group.label}
            standalone={!group.label}
          >
            {group.items.map((item) => {
              const Peek = PEEK_ITEMS.get(item);
              return Peek ? (
                <Peek key={item.label} />
              ) : (
                <NavGroupDefaultItem key={item.label} item={item} />
              );
            })}
          </NavGroup>
        ))}
        <SidebarBannerSlot>
          <NavBanner />
        </SidebarBannerSlot>
        <NavGroup>
          <NavGroupDefaultItem item={NAV.settings} />
          <NavHelp />
        </NavGroup>
      </SidebarContentFlush>
      <SidebarBar edge="bottom">
        <NavUser />
      </SidebarBar>
    </SidebarFrame>
  );
}

/** Mounted in the sidebar body, which survives the closed phone sheet. */
function useSidebarShortcut() {
  const { toggleSidebar } = useSidebar();
  React.useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (
        event.key === SIDEBAR_KEYBOARD_SHORTCUT &&
        (event.metaKey || event.ctrlKey)
      ) {
        event.preventDefault();
        toggleSidebar();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [toggleSidebar]);
}

function SidebarToggle({ placement }: { placement: "nav" | "header" }) {
  const { toggleSidebar, open, openMobile, isMobile } = useSidebar();
  const button = (
    <SidebarToggleButton
      placement={placement}
      aria-expanded={isMobile ? openMobile : open}
      onClick={toggleSidebar}
    >
      <SidebarLeft />
      <Text srOnly>Toggle sidebar</Text>
    </SidebarToggleButton>
  );
  // the phone sheet focuses its first control on open; a tooltip there
  // would cover the workspace, and a touch screen has no hover to want it
  if (isMobile && placement === "nav") return button;
  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger asChild>{button}</TooltipTrigger>
        <TooltipContentShortcut side="right">
          Toggle sidebar
          <KbdGroup>
            <Kbd>⌘</Kbd>
            <Kbd>{SIDEBAR_KEYBOARD_SHORTCUT}</Kbd>
          </KbdGroup>
        </TooltipContentShortcut>
      </Tooltip>
    </TooltipProvider>
  );
}

/** The header's copy of the nav toggle: phones only, where the nav is a sheet. */
export function AppSidebarTrigger() {
  return <SidebarToggle placement="header" />;
}
