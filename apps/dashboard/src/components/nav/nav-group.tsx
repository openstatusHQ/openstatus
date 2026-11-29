"use client";

import { Icon } from "@openstatus/ui/components/custom/icon";
import { Text } from "@openstatus/ui/components/custom/text";
import {
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "@openstatus/ui/components/ui/sidebar";
import { usePathname } from "next/navigation";
import { useId } from "react";

import {
  StatusDot,
  type StatusVariant,
} from "@/components/common/status/status-dot";
import {
  SidebarNavBadge,
  SidebarNavGroup,
  SidebarNavGroupLabel,
  SidebarNavLink,
} from "@/components/content/nav/sidebar-nav";
import type { NavItem } from "@/config/nav";

function topSegment(url: string) {
  return url.split("/")[1] ?? "";
}

/**
 * py-1 keeps groups on the 36px row grid: item (32) + 4 + 4 + label (32)
 * spans two rows (with no gap on `SidebarContent`), so a `NavPeek` beside
 * the sidebar stays aligned.
 */
export function NavGroup({
  label,
  standalone = false,
  children,
  ...props
}: Omit<React.ComponentProps<typeof SidebarNavGroup>, "className"> & {
  label?: string;
  /** unlabelled, yet set apart from the group above by an empty label row */
  standalone?: boolean;
}) {
  const labelId = useId();
  return (
    <SidebarNavGroup
      data-slot="nav-group"
      role={label ? "group" : undefined}
      aria-labelledby={label ? labelId : undefined}
      {...props}
    >
      {label || standalone ? (
        // collapsed, the label is invisible and pulled up over the previous
        // group's last item; let the pointer through to that item
        <SidebarNavGroupLabel
          id={label ? labelId : undefined}
          aria-hidden={label ? undefined : true}
        >
          {label}
        </SidebarNavGroupLabel>
      ) : null}
      <SidebarMenu>{children}</SidebarMenu>
    </SidebarNavGroup>
  );
}

export function NavGroupItem(
  props: React.ComponentProps<typeof SidebarMenuItem>,
) {
  return <SidebarMenuItem data-slot="nav-group-item" {...props} />;
}

export function NavGroupButton({
  item,
  tooltip = true,
  ...props
}: Omit<
  React.ComponentProps<typeof SidebarMenuButton>,
  "tooltip" | "className"
> & {
  item: NavItem;
  /** false when something else (a peek card) already explains the item */
  tooltip?: boolean;
}) {
  const pathname = usePathname();
  const { setOpenMobile } = useSidebar();
  const current = topSegment(pathname);
  return (
    <SidebarMenuButton
      data-slot="nav-group-button"
      isActive={current !== "" && current === topSegment(item.href)}
      asChild
      tooltip={tooltip ? item.label : undefined}
      {...props}
    >
      <SidebarNavLink href={item.href} onClick={() => setOpenMobile(false)}>
        <Icon icon={item.icon} />
        <Text>{item.label}</Text>
      </SidebarNavLink>
    </SidebarMenuButton>
  );
}

/** Status dot with an optional count, e.g. how many monitors there are. */
export function NavGroupStatus({
  variant,
  count,
  label,
  ...props
}: Omit<React.ComponentProps<typeof SidebarNavBadge>, "className"> & {
  variant: StatusVariant;
  count?: number;
  /** screen-reader text, e.g. "14 monitors, 2 need attention" */
  label: string;
}) {
  return (
    <SidebarNavBadge data-slot="nav-group-status" {...props}>
      {count ? <Text aria-hidden="true">{count}</Text> : null}
      <StatusDot variant={variant} />
      <Text srOnly>{label}</Text>
    </SidebarNavBadge>
  );
}

/** Default rendering of a config item: its button plus its text badge. */
export function NavGroupDefaultItem({ item }: { item: NavItem }) {
  return (
    <NavGroupItem>
      <NavGroupButton item={item} />
      {item.badge ? (
        <SidebarNavBadge data-slot="nav-group-badge">
          {item.badge}
        </SidebarNavBadge>
      ) : null}
    </NavGroupItem>
  );
}
