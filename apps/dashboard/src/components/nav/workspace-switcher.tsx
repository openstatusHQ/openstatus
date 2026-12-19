"use client";

import { Expand, Add } from "@openstatus/icons";
import { Icon } from "@openstatus/ui/components/custom/icon";
import { Stack } from "@openstatus/ui/components/custom/stack";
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
  NavMenuCheck,
  NavMenuContent,
  NavMenuItem,
  NavMenuLabel,
  NavMenuMeta,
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

  if (!workspace) return null;

  const trialDaysLeft = workspace.trialDaysLeft;

  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <SidebarNavButton look="workspace" framed={framed}>
              <SidebarWorkspaceAvatar
                src={`https://api.dicebear.com/9.x/glass/svg?seed=${workspace.slug}`}
              />
              <SidebarIdentity>
                <Text as="div" truncate weight="medium">
                  {workspace.name || "Untitled workspace"}
                </Text>
                {/* the slug gives way, the plan stays readable */}
                <Text as="div" truncate size="xs">
                  <Stack direction="row" gap="1">
                    <NavMono truncate>{workspace.slug}</NavMono>
                    <Text tone="muted" shrink={false}>
                      ·
                    </Text>
                    {trialDaysLeft ? (
                      <Text
                        tabular
                        shrink={false}
                        tone={
                          trialDaysLeft <= TRIAL_BANNER_DAYS
                            ? "warning"
                            : "muted"
                        }
                      >
                        trial · {trialDaysLeft}d
                      </Text>
                    ) : (
                      <Text tone="muted" shrink={false}>
                        {workspace.plan === "team" ? "pro" : workspace.plan}
                      </Text>
                    )}
                  </Stack>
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
            {workspaces?.map((item) => (
              <NavMenuItem
                key={item.id}
                mono
                aria-current={item.id === workspace.id ? "true" : undefined}
                onClick={() => {
                  switchWorkspace(item.slug);
                  setOpenMobile(false);
                }}
              >
                <NavMenuCheck checked={item.id === workspace.id} />
                <Text truncate>{item.name || "Untitled workspace"}</Text>
                <NavMenuMeta>{item.slug}</NavMenuMeta>
              </NavMenuItem>
            ))}
            <DropdownMenuSeparator />
            <NavMenuItem mono asChild>
              <Link href="/settings/general#team-members">
                <Add />
                Add team member
              </Link>
            </NavMenuItem>
          </NavMenuContent>
        </DropdownMenu>
      </SidebarMenuItem>
    </SidebarMenu>
  );
}
