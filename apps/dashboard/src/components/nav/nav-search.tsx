"use client";

import { Search } from "@openstatus/icons";
import { Text } from "@openstatus/ui/components/custom/text";
import { Kbd } from "@openstatus/ui/components/ui/kbd";
import {
  SidebarMenuItem,
  useSidebar,
} from "@openstatus/ui/components/ui/sidebar";

import { useCommandMenu } from "@/components/command-menu/provider";
import {
  SidebarNavButton,
  SidebarNavShortcut,
} from "@/components/content/nav/sidebar-nav";

export function NavSearch() {
  const { setOpen } = useCommandMenu();
  const { setOpenMobile } = useSidebar();
  return (
    <SidebarMenuItem>
      <SidebarNavButton
        look="search"
        onClick={() => {
          setOpenMobile(false);
          setOpen(true);
        }}
        tooltip="Search"
      >
        <Search />
        <Text>Search</Text>
        <SidebarNavShortcut>
          <Kbd>⌘</Kbd>
          <Kbd>K</Kbd>
        </SidebarNavShortcut>
      </SidebarNavButton>
    </SidebarMenuItem>
  );
}
