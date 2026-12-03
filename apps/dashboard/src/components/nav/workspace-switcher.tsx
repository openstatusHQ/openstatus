"use client";

import { Expand, Add } from "@openstatus/icons";
import { Icon } from "@openstatus/ui/components/custom/icon";
import { Text } from "@openstatus/ui/components/custom/text";
import {
  DropdownMenu,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@openstatus/ui/components/ui/dropdown-menu";
import {
  SidebarMenu,
  SidebarMenuItem,
  useSidebar,
} from "@openstatus/ui/components/ui/sidebar";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";

import {
  NavMenuContent,
  NavMenuItem,
  NavMenuLabel,
} from "@/components/content/nav/menu";
import {
  NavMono,
  SidebarIdentity,
  SidebarNavButton,
  SidebarWorkspaceAvatar,
} from "@/components/content/nav/sidebar-nav";
import { TRIAL_BANNER_DAYS } from "@/lib/trial";
import { useTRPC } from "@/lib/trpc/client";
import { switchWorkspace } from "@/lib/workspace-cookie";

interface WorkspaceSwitcherProps {
  side?: React.ComponentProps<typeof NavMenuContent>["side"];
  /** Bordered, for use outside the sidebar. */
  framed?: boolean;
}

export function WorkspaceSwitcher({ side, framed }: WorkspaceSwitcherProps) {
  const { isMobile, setOpenMobile } = useSidebar();
  const trpc = useTRPC();
  const { data: workspace } = useQuery(trpc.workspace.get.queryOptions());
  const { data: workspaces } = useQuery(trpc.workspace.list.queryOptions());
  const { data: card } = useQuery({
    ...trpc.stripeRouter.getPaymentMethod.queryOptions(),
    enabled: workspace?.trialDaysLeft != null,
  });

  if (!workspace) return null;

  const trialDaysLeft = workspace.trialDaysLeft;

  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <SidebarNavButton look="bar" framed={framed}>
              <SidebarWorkspaceAvatar
                src={`https://api.dicebear.com/9.x/glass/svg?seed=${workspace.slug}`}
              />
              <SidebarIdentity>
                <Text as="div" truncate weight="medium">
                  {workspace.name || "Untitled Workspace"}
                </Text>
                <Text as="div" truncate size="xs">
                  <NavMono>{workspace.slug}</NavMono>{" "}
                  {trialDaysLeft ? (
                    <Text
                      tabular
                      tone={
                        trialDaysLeft <= TRIAL_BANNER_DAYS && card === null
                          ? "warning"
                          : "muted"
                      }
                    >
                      trial · {trialDaysLeft}d
                    </Text>
                  ) : (
                    <Text tone="muted">
                      {workspace.plan === "team" ? "pro" : workspace.plan}
                    </Text>
                  )}
                </Text>
              </SidebarIdentity>
              <Icon icon={Expand} push />
            </SidebarNavButton>
          </DropdownMenuTrigger>
          <NavMenuContent
            align="start"
            side={side ?? (isMobile ? "bottom" : "right")}
          >
            <NavMenuLabel>Workspaces</NavMenuLabel>
            {workspaces?.map((workspace) => (
              <NavMenuItem
                key={workspace.id}
                onClick={() => {
                  switchWorkspace(workspace.slug);
                  setOpenMobile(false);
                }}
                roomy
              >
                <Text truncate>{workspace.name || "Untitled Workspace"}</Text>
                <Text truncate tone="muted" font="mono" size="xs">
                  {workspace.slug}
                </Text>
              </NavMenuItem>
            ))}
            <DropdownMenuSeparator />
            <NavMenuItem roomy asChild>
              <Link href="/settings/general">
                <Add />
                <NavMono as="div" muted>
                  Add team member
                </NavMono>
              </Link>
            </NavMenuItem>
          </NavMenuContent>
        </DropdownMenu>
      </SidebarMenuItem>
    </SidebarMenu>
  );
}
