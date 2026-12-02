"use client";

import { Help } from "@openstatus/icons";
import { Icon } from "@openstatus/ui/components/custom/icon";
import { Text } from "@openstatus/ui/components/custom/text";
import {
  DropdownMenu,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@openstatus/ui/components/ui/dropdown-menu";
import {
  SidebarMenuItem,
  useSidebar,
} from "@openstatus/ui/components/ui/sidebar";
import Link from "next/link";

import { NavMenuContent, NavMenuLabel } from "@/components/content/nav/menu";
import { SidebarNavButton } from "@/components/content/nav/sidebar-nav";
import { FormDialogSupportContact } from "@/components/forms/support-contact/dialog";
import {
  HELP_ASK_AGENT,
  HELP_CONNECT_AGENT,
  HELP_LINKS,
  HELP_SUPPORT,
} from "@/config/help";
import { useCopyAgentPrompt } from "@/hooks/use-copy-agent-prompt";

export function NavHelp() {
  const { isMobile } = useSidebar();
  const { copyPrompt } = useCopyAgentPrompt("ask", "help");
  return (
    <SidebarMenuItem>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <SidebarNavButton look="mono" tooltip="Help">
            <Help />
            <Text>Help</Text>
          </SidebarNavButton>
        </DropdownMenuTrigger>
        <NavMenuContent
          width="fixed"
          side={isMobile ? "bottom" : "right"}
          align="end"
        >
          <NavMenuLabel>Agents</NavMenuLabel>
          <DropdownMenuItem onSelect={() => void copyPrompt()}>
            <Icon icon={HELP_ASK_AGENT.icon} />
            {HELP_ASK_AGENT.label}
          </DropdownMenuItem>
          <DropdownMenuItem asChild>
            <Link href={HELP_CONNECT_AGENT.href}>
              <Icon icon={HELP_CONNECT_AGENT.icon} />
              {HELP_CONNECT_AGENT.label}
            </Link>
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <NavMenuLabel>Help</NavMenuLabel>
          <FormDialogSupportContact>
            <DropdownMenuItem onSelect={(e) => e.preventDefault()}>
              <Icon icon={HELP_SUPPORT.icon} />
              {HELP_SUPPORT.label}
            </DropdownMenuItem>
          </FormDialogSupportContact>
          {HELP_LINKS.map((item) => (
            <DropdownMenuItem key={item.label} asChild>
              <Link href={item.href} target="_blank" rel="noreferrer">
                <Icon icon={item.icon} />
                {item.label}
              </Link>
            </DropdownMenuItem>
          ))}
        </NavMenuContent>
      </DropdownMenu>
    </SidebarMenuItem>
  );
}
