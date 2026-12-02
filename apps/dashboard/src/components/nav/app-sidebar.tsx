"use client";

import { SidebarLeft } from "@openstatus/icons";
import { Text } from "@openstatus/ui/components/custom/text";
import { Kbd, KbdGroup } from "@openstatus/ui/components/ui/kbd";
import {
  Sidebar,
  SidebarRail,
  useSidebar,
} from "@openstatus/ui/components/ui/sidebar";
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
  SidebarSeparatorFlush,
  SidebarToggleButton,
} from "@/components/content/nav/sidebar-nav";
import { NavGroup, NavGroupDefaultItem } from "@/components/nav/nav-group";
import { NavMonitorsItem } from "@/components/nav/nav-monitors";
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
]);

export function AppSidebar({ ...props }: React.ComponentProps<typeof Sidebar>) {
  return (
    <Sidebar collapsible="icon" {...props}>
      <SidebarBar edge="top">
        <WorkspaceSwitcher />
      </SidebarBar>
      <SidebarContentFlush>
        <NavGroup inset="top">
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
        <SidebarSeparatorFlush />
        <NavGroup inset="block">
          <NavGroupDefaultItem item={NAV.settings} />
          <NavHelp />
        </NavGroup>
      </SidebarContentFlush>
      <SidebarBar edge="bottom">
        <NavUser />
      </SidebarBar>
      <SidebarRail />
    </Sidebar>
  );
}

export function AppSidebarTrigger() {
  const { toggleSidebar } = useSidebar();

  // Adds a keyboard shortcut to toggle the sidebar.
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

  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger asChild>
          <SidebarToggleButton onClick={toggleSidebar}>
            <SidebarLeft />
            <Text srOnly>Toggle Sidebar</Text>
          </SidebarToggleButton>
        </TooltipTrigger>
        <TooltipContentShortcut side="right">
          Toggle Sidebar
          <KbdGroup>
            <Kbd>⌘</Kbd>
            <Kbd>{SIDEBAR_KEYBOARD_SHORTCUT}</Kbd>
          </KbdGroup>
        </TooltipContentShortcut>
      </Tooltip>
    </TooltipProvider>
  );
}
