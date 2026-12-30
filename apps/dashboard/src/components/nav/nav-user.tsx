"use client";

import {
  Expand,
  Billing,
  System,
  Logout,
  Dark,
  AI,
  Light,
  Account,
} from "@openstatus/icons";
import { Icon } from "@openstatus/ui/components/custom/icon";
import { Text } from "@openstatus/ui/components/custom/text";
import {
  DropdownMenu,
  DropdownMenuItem,
  DropdownMenuPortal,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuTrigger,
} from "@openstatus/ui/components/ui/dropdown-menu";
import {
  SidebarMenu,
  SidebarMenuItem,
  useSidebar,
} from "@openstatus/ui/components/ui/sidebar";
import { personName } from "@openstatus/utils";
import { useMutation, useQuery } from "@tanstack/react-query";
import { signOut } from "next-auth/react";
import { useTheme } from "next-themes";
import Link from "next/link";
import { toast } from "sonner";

import {
  NavMenuContent,
  NavMenuGroup,
  NavMenuHeader,
  NavMenuItem,
  NavMenuSubContent,
  NavMenuSubTrigger,
} from "@/components/content/nav/menu";
import {
  NavMono,
  SidebarIdentity,
  SidebarNavButton,
  SidebarUserAvatar,
} from "@/components/content/nav/sidebar-nav";
import { useTRPC } from "@/lib/trpc/client";

export function NavUser() {
  const { isMobile, setOpenMobile, state } = useSidebar();
  const { theme, setTheme } = useTheme();
  const trpc = useTRPC();
  const { data: workspace } = useQuery(trpc.workspace.get.queryOptions());
  const { data: user } = useQuery(trpc.user.get.queryOptions());
  const paymentMethodSetupMutation = useMutation(
    trpc.stripeRouter.getPaymentMethodSetupSession.mutationOptions({
      onSuccess: (url) => {
        if (url) window.location.assign(url);
      },
      onError: (error) => toast.error(error.message),
    }),
  );

  if (!user || !workspace) return null;

  const userName = personName(user) ?? "";
  const isTrialing = workspace.trialDaysLeft !== null;

  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <SidebarNavButton look="bar">
              <SidebarUserAvatar
                src={user.photoUrl}
                name={userName}
                uppercase
              />
              <SidebarIdentity>
                <Text truncate weight="medium">
                  {userName}
                </Text>
                <NavMono truncate size="xs">
                  {user.email}
                </NavMono>
              </SidebarIdentity>
              <Icon icon={Expand} push />
            </SidebarNavButton>
          </DropdownMenuTrigger>
          <NavMenuContent side={isMobile ? "bottom" : "right"} align="end">
            {/* only the collapsed nav: its button is an avatar, so the menu says who */}
            {state === "collapsed" && !isMobile ? (
              <>
                <NavMenuHeader>
                  <SidebarUserAvatar src={user.photoUrl} name={userName} />
                  <SidebarIdentity>
                    <Text truncate weight="medium">
                      {userName}
                    </Text>
                    <NavMono truncate size="xs">
                      {user.email}
                    </NavMono>
                  </SidebarIdentity>
                </NavMenuHeader>
                <DropdownMenuSeparator />
              </>
            ) : null}
            {isTrialing ? (
              <>
                <NavMenuItem
                  mono
                  onClick={() =>
                    paymentMethodSetupMutation.mutate({
                      workspaceSlug: workspace.slug,
                      successUrl: `${window.location.origin}/settings/billing?setup=true`,
                      cancelUrl: `${window.location.origin}/settings/billing`,
                    })
                  }
                  disabled={paymentMethodSetupMutation.isPending}
                >
                  <Billing />
                  Add payment method
                </NavMenuItem>
                <DropdownMenuSeparator />
              </>
            ) : workspace.plan === "free" ? (
              <>
                <NavMenuItem mono asChild>
                  <Link
                    href="/settings/billing#plans"
                    onClick={() => setOpenMobile(false)}
                  >
                    <AI />
                    Upgrade workspace
                  </Link>
                </NavMenuItem>
                <DropdownMenuSeparator />
              </>
            ) : null}
            <NavMenuGroup>
              <DropdownMenuItem asChild>
                <Link
                  href="/settings/account"
                  onClick={() => setOpenMobile(false)}
                >
                  <Account />
                  Account
                </Link>
              </DropdownMenuItem>
              <DropdownMenuSub>
                <NavMenuSubTrigger>
                  {theme === "dark" ? (
                    <Dark />
                  ) : theme === "light" ? (
                    <Light />
                  ) : (
                    <System />
                  )}
                  Theme
                </NavMenuSubTrigger>
                <DropdownMenuPortal>
                  <NavMenuSubContent>
                    <DropdownMenuItem onClick={() => setTheme("light")}>
                      <Light /> Light
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={() => setTheme("dark")}>
                      <Dark /> Dark
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={() => setTheme("system")}>
                      <System /> System
                    </DropdownMenuItem>
                  </NavMenuSubContent>
                </DropdownMenuPortal>
              </DropdownMenuSub>
              <DropdownMenuItem asChild>
                <Link
                  href="/settings/billing"
                  onClick={() => setOpenMobile(false)}
                >
                  <Billing />
                  Billing
                </Link>
              </DropdownMenuItem>
            </NavMenuGroup>
            <DropdownMenuSeparator />
            <NavMenuItem mono onClick={() => signOut()}>
              <Logout />
              Log out
            </NavMenuItem>
          </NavMenuContent>
        </DropdownMenu>
      </SidebarMenuItem>
    </SidebarMenu>
  );
}
