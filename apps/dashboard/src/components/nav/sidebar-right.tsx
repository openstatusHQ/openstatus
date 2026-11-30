"use client";

import { Sidebar as SidebarIcon } from "@openstatus/icons";
import { Text } from "@openstatus/ui/components/custom/text";
import { Kbd, KbdGroup } from "@openstatus/ui/components/ui/kbd";
import {
  SidebarFooter,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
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
  SidebarContentFlush,
  SidebarSeparatorFlush,
  SidebarToggleButton,
} from "@/components/content/nav/sidebar-nav";
import {
  SidebarPanel,
  SidebarPanelHeader,
  SidebarPanelHeaderAction,
} from "@/components/content/nav/sidebar-panel";

import { SidebarMetadata, type SidebarMetadataProps } from "./sidebar-metadata";

const SIDEBAR_KEYBOARD_SHORTCUT = "]";

type SidebarRightProps = Omit<
  React.ComponentProps<typeof SidebarPanel>,
  "className"
> & {
  header: string;
  metadata: SidebarMetadataProps[];
  footerButton?: React.ComponentProps<typeof SidebarMenuButton>;
};

export function SidebarRight({
  header,
  metadata,
  footerButton,
  ...props
}: SidebarRightProps) {
  return (
    <SidebarPanel {...props}>
      <SidebarPanelHeader>
        {header}
        <SidebarPanelHeaderAction>
          <TooltipProvider>
            <Tooltip>
              <TooltipTrigger asChild>
                <SidebarTrigger />
              </TooltipTrigger>
              <TooltipContentShortcut side="left">
                Toggle Sidebar
                <KbdGroup>
                  <Kbd>⌘</Kbd>
                  <Kbd>{SIDEBAR_KEYBOARD_SHORTCUT}</Kbd>
                </KbdGroup>
              </TooltipContentShortcut>
            </Tooltip>
          </TooltipProvider>
        </SidebarPanelHeaderAction>
      </SidebarPanelHeader>
      <SidebarContentFlush>
        {metadata.map((item) => (
          <SidebarMetadata key={item.label} {...item} />
        ))}
      </SidebarContentFlush>
      <SidebarSeparatorFlush />
      {footerButton ? (
        <SidebarFooter>
          <SidebarMenu>
            <SidebarMenuItem>
              <SidebarMenuButton {...footerButton} />
            </SidebarMenuItem>
          </SidebarMenu>
        </SidebarFooter>
      ) : null}
    </SidebarPanel>
  );
}

export function SidebarTrigger({
  onClick,
  ...props
}: Omit<React.ComponentProps<typeof SidebarToggleButton>, "className">) {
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

  return (
    <SidebarToggleButton
      onClick={(event) => {
        onClick?.(event);
        toggleSidebar();
      }}
      {...props}
    >
      <SidebarIcon />
      <Text srOnly>Toggle Sidebar</Text>
    </SidebarToggleButton>
  );
}
