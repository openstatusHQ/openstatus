import { Close, type IconType } from "@openstatus/icons";
import {
  Avatar,
  AvatarFallback,
  AvatarImage,
} from "@openstatus/ui/components/ui/avatar";
import { Button } from "@openstatus/ui/components/ui/button";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenuAction,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
} from "@openstatus/ui/components/ui/sidebar";
import { cn } from "@openstatus/ui/lib/utils";
import { type VariantProps, cva } from "class-variance-authority";
import NextLink from "next/link";

/** Transparent: it is fixed above the card and would cover the card's 1px ring. */
export function SidebarFrame({
  className,
  ...props
}: Omit<React.ComponentProps<typeof Sidebar>, "collapsible" | "variant">) {
  return (
    <Sidebar
      collapsible="icon"
      variant="sidebar"
      className={cn(
        "group-data-[side=left]:border-r-0 *:data-[slot=sidebar-inner]:bg-transparent",
        className,
      )}
      {...props}
    />
  );
}

/** `top`: toggle and workspace, level with the card's header. `bottom`: the user. */
export function SidebarBar({
  edge,
  className,
  ...props
}: React.ComponentProps<"div"> & { edge: "top" | "bottom" }) {
  return edge === "top" ? (
    <SidebarHeader
      className={cn(
        // One layout in both states, so nothing jumps: the toggle is pinned
        // top left; the bar grows and the workspace slides under the toggle.
        "flex h-12 shrink-0 flex-row items-start gap-1 px-2 pt-2 pb-0 md:mt-2",
        // in the sheet: the workspace button 8px from the top, as from the sides
        "max-md:pt-3",
        // on the sidebar's width timing (200ms linear)
        "transition-height duration-200 ease-linear group-data-[collapsible=icon]:h-23 motion-reduce:transition-none",
        // a 40px row centred on the 32px toggle
        "*:data-[slot=sidebar-menu]:-mt-1 *:data-[slot=sidebar-menu]:transition-transform *:data-[slot=sidebar-menu]:duration-200 *:data-[slot=sidebar-menu]:ease-linear motion-reduce:*:data-[slot=sidebar-menu]:transition-none",
        // collapsed: the workspace sits on the page's tab row, as the toggle sits on the breadcrumb
        "group-data-[collapsible=icon]:*:data-[slot=sidebar-menu]:-translate-x-9 group-data-[collapsible=icon]:*:data-[slot=sidebar-menu]:translate-y-12",
        className,
      )}
      {...props}
    />
  ) : (
    // 4px on top, as the top bar has under the workspace button
    <SidebarFooter className={cn("px-2 pt-1 pb-2", className)} {...props} />
  );
}

/** No gap: the groups' own padding keeps rows on the 36px grid. */
export function SidebarContentFlush({
  className,
  ...props
}: React.ComponentProps<typeof SidebarContent>) {
  return <SidebarContent className={cn("gap-0", className)} {...props} />;
}

/**
 * 4px above and below, on every group: with the bars' own 4px that leaves 8px
 * between the workspace button and the first row, and the last row and the user.
 */
export function SidebarNavGroup({
  className,
  ...props
}: React.ComponentProps<typeof SidebarGroup>) {
  return <SidebarGroup className={cn("py-1", className)} {...props} />;
}

/** Collapsed, the label is pulled up over the previous item; the pointer passes through. */
export function SidebarNavGroupLabel({
  className,
  ...props
}: React.ComponentProps<typeof SidebarGroupLabel>) {
  return (
    <SidebarGroupLabel
      className={cn(
        "group-data-[collapsible=icon]:pointer-events-none",
        className,
      )}
      {...props}
    />
  );
}

const buttonVariants = cva("", {
  variants: {
    look: {
      // a row that opens a menu is marked like the current row while it is open
      mono: "text-muted-foreground data-[state=open]:bg-sidebar-accent data-[state=open]:text-sidebar-accent-foreground font-commit-mono tracking-tight",
      // the same 40px and 24px avatar as the workspace button above it; 4px
      // in puts the avatar on the row icons' centre and the chevron's drawn
      // edge on the badges' edge
      bar: "data-[state=open]:bg-sidebar-accent data-[state=open]:text-sidebar-accent-foreground h-10 gap-2 rounded-md px-1 group-data-[collapsible=icon]:p-1!",
      workspace:
        "data-[state=open]:bg-sidebar-accent data-[state=open]:text-sidebar-accent-foreground h-10 gap-2 rounded-md pr-1 pl-1.5 group-data-[collapsible=icon]:p-1! [&_[data-slot=sidebar-workspace-avatar]]:size-6 [&_[data-slot=sidebar-workspace-avatar]]:rounded-sm",
      search:
        "group/search text-muted-foreground data-[state=open]:text-sidebar-accent-foreground",
      cta: "justify-center border",
    },
    /** Bordered on the page background, for a button outside the sidebar. */
    framed: { true: "border-border bg-background rounded-md border" },
  },
});

/** `search` is the outlined ⌘K row, `cta` a centred bordered action. */
export function SidebarNavButton({
  className,
  look,
  framed,
  ...props
}: Omit<React.ComponentProps<typeof SidebarMenuButton>, "size" | "variant"> & {
  look: NonNullable<VariantProps<typeof buttonVariants>["look"]>;
  framed?: boolean;
}) {
  return (
    <SidebarMenuButton
      size={look === "bar" || look === "workspace" ? "lg" : "default"}
      variant={look === "search" ? "outline" : "default"}
      className={cn(buttonVariants({ look, framed }), className)}
      {...props}
    />
  );
}

/** The link inside a `SidebarMenuButton asChild`, in the nav typeface. */
export function SidebarNavLink({
  className,
  ...props
}: React.ComponentProps<typeof NextLink>) {
  return (
    <NextLink
      className={cn(
        // A row recedes, icon and label, until it is current or hovered (the
        // button's own variants restore the colour), as a tab does. The
        // icon-only sidebar follows the same rule.
        "text-muted-foreground font-commit-mono tracking-tight",
        className,
      )}
      {...props}
    />
  );
}

export function SidebarNavBadge({
  className,
  ...props
}: React.ComponentProps<typeof SidebarMenuBadge>) {
  return (
    <SidebarMenuBadge
      className={cn(
        "font-commit-mono text-muted-foreground gap-1.5",
        className,
      )}
      {...props}
    />
  );
}

/** Trailing key hint of the `search` button; hidden when the sidebar is collapsed. */
export function SidebarNavShortcut({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="sidebar-nav-shortcut"
      className={cn(
        "group-hover/search:text-foreground ms-auto space-x-1 font-mono group-data-[collapsible=icon]:hidden",
        className,
      )}
      {...props}
    />
  );
}

/** 32px, so it centres in the 48px rail. */
export function SidebarToggleButton({
  className,
  placement = "nav",
  ...props
}: React.ComponentProps<typeof Button> & { placement?: "nav" | "header" }) {
  return (
    <Button
      variant="ghost"
      size="icon"
      className={cn(
        "text-muted-foreground hover:text-foreground size-8 shrink-0",
        placement === "nav" && "hover:bg-sidebar-accent",
        placement === "header" && "md:hidden",
        className,
      )}
      {...props}
      // after the spread: a tooltip trigger around it passes its own slot
      data-sidebar="trigger"
      data-slot="sidebar-trigger"
    />
  );
}

/** Title over a subtitle next to an avatar. */
export function SidebarIdentity({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="sidebar-identity"
      className={cn("grid flex-1 text-left text-sm leading-tight", className)}
      {...props}
    />
  );
}

const MONO_SIZE = { xs: "text-xs" } as const;

/** Text in the nav typeface: commit-mono with tight tracking. */
export function NavMono({
  as: Tag = "span",
  size,
  muted,
  truncate,
  className,
  ...props
}: React.HTMLAttributes<HTMLElement> & {
  as?: "span" | "div";
  size?: keyof typeof MONO_SIZE;
  muted?: boolean;
  truncate?: boolean;
}) {
  return (
    <Tag
      data-slot="nav-mono"
      className={cn(
        "font-commit-mono tracking-tight",
        size && MONO_SIZE[size],
        muted && "text-muted-foreground",
        truncate && "truncate",
        className,
      )}
      {...props}
    />
  );
}

export function SidebarUserAvatar({
  src,
  name,
  uppercase,
}: {
  src?: string | null;
  name: string;
  uppercase?: boolean;
}) {
  return (
    <Avatar className="size-6 rounded-sm">
      <AvatarImage src={src ?? undefined} alt={name} />
      <AvatarFallback
        className={cn("rounded-sm text-xs", uppercase && "uppercase")}
      >
        {name.slice(0, 2)}
      </AvatarFallback>
    </Avatar>
  );
}

export function SidebarWorkspaceAvatar({ src }: { src: string }) {
  return (
    <div
      data-slot="sidebar-workspace-avatar"
      className="bg-sidebar-primary flex aspect-square size-8 shrink-0 items-center justify-center overflow-hidden rounded-lg"
    >
      <img src={src} alt="" className="size-full" />
    </div>
  );
}

/** Pinned above the bottom group; pads itself only while it holds a banner. */
export function SidebarBannerSlot({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="sidebar-banner-slot"
      className={cn(
        "mt-auto px-2 pb-1 group-data-[collapsible=icon]:pt-0! group-data-[collapsible=icon]:pb-1! has-[>*]:pt-1 has-[>*]:pb-2",
        className,
      )}
      {...props}
    />
  );
}

export function SidebarBanner({
  className,
  ...props
}: React.ComponentProps<typeof SidebarGroup>) {
  return (
    <SidebarGroup
      className={cn(
        "bg-background rounded-lg border px-2 py-1.5 group-data-[collapsible=icon]:hidden",
        className,
      )}
      {...props}
    />
  );
}

export function SidebarBannerHeader({
  children,
  onClose,
  closeLabel,
}: {
  children: React.ReactNode;
  onClose: () => void;
  closeLabel?: string;
}) {
  return (
    <SidebarGroupLabel className="flex h-7 items-center justify-between pr-0 pl-0">
      <span>{children}</span>
      <SidebarMenuAction
        onClick={onClose}
        className="relative top-0 right-0"
        aria-label={closeLabel}
      >
        <Close className="text-muted-foreground" size={16} />
      </SidebarMenuAction>
    </SidebarGroupLabel>
  );
}

const bannerItemVariants = cva("", {
  variants: {
    look: {
      row: "flex items-center gap-2 text-sm",
      text: "text-muted-foreground text-sm",
      action: "pt-1",
      footnote: "text-muted-foreground text-center text-[10px]",
    },
  },
  defaultVariants: { look: "row" },
});

export function SidebarBannerItem({
  className,
  look,
  ...props
}: React.ComponentProps<typeof SidebarMenuItem> &
  VariantProps<typeof bannerItemVariants>) {
  return (
    <SidebarMenuItem
      className={cn(bannerItemVariants({ look }), className)}
      {...props}
    />
  );
}

/** Leading glyph of a row that is not done yet, fainter than a muted icon. */
export function SidebarBannerBullet({ icon: Glyph }: { icon: IconType }) {
  return (
    <Glyph aria-hidden className="text-muted-foreground/50 size-3 shrink-0" />
  );
}

/** Unstyled link or button of a banner row; inherits the row's text. */
export function SidebarBannerLink(props: React.ComponentProps<"a">) {
  return <a data-slot="sidebar-banner-link" {...props} />;
}

export function SidebarBannerAction(props: React.ComponentProps<"button">) {
  return <button type="button" data-slot="sidebar-banner-action" {...props} />;
}

export function SidebarBannerButton({
  className,
  ...props
}: React.ComponentProps<typeof Button>) {
  return <Button size="sm" className={cn("w-full", className)} {...props} />;
}
