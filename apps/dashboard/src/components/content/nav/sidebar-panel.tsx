import { ChevronRight, More } from "@openstatus/icons";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@openstatus/ui/components/ui/collapsible";
import {
  Sidebar,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuAction,
  SidebarMenuButton,
  SidebarMenuItem,
} from "@openstatus/ui/components/ui/sidebar";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@openstatus/ui/components/ui/table";
import { cn } from "@openstatus/ui/lib/utils";
import NextLink from "next/link";

/** The right-hand sidebar, starting below the app header. */
export function SidebarPanel({
  className,
  ...props
}: Omit<React.ComponentProps<typeof Sidebar>, "side" | "collapsible">) {
  return (
    <Sidebar
      collapsible="offcanvas"
      side="right"
      className={cn("top-14 flex h-[calc(100svh_-_56px)]", className)}
      {...props}
    />
  );
}

export function SidebarPanelHeader({
  className,
  ...props
}: React.ComponentProps<typeof SidebarHeader>) {
  return (
    <SidebarHeader
      className={cn("border-sidebar-border relative border-b", className)}
      {...props}
    />
  );
}

/** Hangs its toggle outside the panel's left edge, so it stays reachable when closed. */
export function SidebarPanelHeaderAction({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="sidebar-panel-header-action"
      className={cn(
        "absolute inset-y-0 -left-9 z-10 flex items-center justify-center",
        className,
      )}
      {...props}
    />
  );
}

/** A collapsible, edge-to-edge section; open by default. */
export function SidebarPanelSection({
  label,
  children,
}: {
  label: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <SidebarGroup className="p-0">
      <Collapsible defaultOpen className="group/collapsible border-b">
        <SidebarGroupLabel
          asChild
          className="group/label text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground h-9 w-full rounded-none text-sm"
        >
          <CollapsibleTrigger>
            {label}{" "}
            <ChevronRight className="ml-auto transition-transform group-data-[state=open]/collapsible:rotate-90" />
          </CollapsibleTrigger>
        </SidebarGroupLabel>
        <CollapsibleContent>
          <SidebarGroupContent className="border-t">
            {children}
          </SidebarGroupContent>
        </CollapsibleContent>
      </Collapsible>
    </SidebarGroup>
  );
}

export function SidebarPanelEmpty({
  className,
  ...props
}: React.ComponentProps<"p">) {
  return (
    <p
      data-slot="sidebar-panel-empty"
      className={cn("text-muted-foreground px-2 py-2 text-sm", className)}
      {...props}
    />
  );
}

/** Label/value rows; the header is for screen readers only. */
export function SidebarPanelTable({ children }: { children: React.ReactNode }) {
  return (
    <Table>
      <TableHeader className="sr-only">
        <TableRow>
          <TableHead className="w-26">Label</TableHead>
          <TableHead>Value</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>{children}</TableBody>
    </Table>
  );
}

export function SidebarPanelRow({
  className,
  ...props
}: React.ComponentProps<typeof TableRow>) {
  return <TableRow className={cn("group/row", className)} {...props} />;
}

export function SidebarPanelLabelCell({
  children,
  nested,
  className,
  ...props
}: React.ComponentProps<typeof TableCell> & { nested?: boolean }) {
  return (
    <TableCell
      className={cn("text-muted-foreground w-26 border-r", className)}
      {...props}
    >
      <div className="max-w-[90px] min-w-[90px] truncate">
        {nested ? "└ " : ""}
        {children}
      </div>
    </TableCell>
  );
}

export function SidebarPanelValueCell({
  className,
  copyable,
  ...props
}: React.ComponentProps<typeof TableCell> & { copyable?: boolean }) {
  return (
    <TableCell
      className={cn(
        "max-w-0 truncate font-mono",
        copyable && "cursor-pointer",
        className,
      )}
      {...props}
    />
  );
}

/** The truncating text of a value cell; a tooltip trigger can render as it. */
export function SidebarPanelValueText({
  className,
  ...props
}: React.ComponentProps<"span">) {
  return <span className={cn("block truncate", className)} {...props} />;
}

export function SidebarPanelList({ children }: { children: React.ReactNode }) {
  return (
    <SidebarGroup className="p-0">
      <SidebarMenu className="gap-0">{children}</SidebarMenu>
    </SidebarGroup>
  );
}

export function SidebarPanelListItem({
  className,
  ...props
}: React.ComponentProps<typeof SidebarMenuItem>) {
  return (
    <SidebarMenuItem
      className={cn("border-b last:border-b-0", className)}
      {...props}
    />
  );
}

/** Flat like a table row: square, edge-to-edge, cell padding. A link when `href` is set. */
export function SidebarPanelListButton({
  href,
  active,
  children,
}: {
  href?: string;
  active?: boolean;
  children: React.ReactNode;
}) {
  return (
    <SidebarMenuButton
      asChild
      isActive={active}
      className="h-9 rounded-none px-2 group-has-data-[sidebar=menu-action]/menu-item:pr-2"
    >
      {href ? (
        <NextLink href={href}>{children}</NextLink>
      ) : (
        <button type="button">{children}</button>
      )}
    </SidebarMenuButton>
  );
}

/**
 * Hover-revealed `…` of a list row. A solid backdrop with a gradient to its
 * left covers the row's meta; the 36px row re-centers it and keeps the ring inset.
 */
export function SidebarPanelListAction({
  className,
  ...props
}: Omit<React.ComponentProps<typeof SidebarMenuAction>, "children">) {
  return (
    <SidebarMenuAction
      showOnHover
      className={cn(
        "bg-sidebar-accent before:from-sidebar-accent -translate-y-1/2 peer-data-[size=default]/menu-button:top-1/2 before:absolute before:inset-y-0 before:right-full before:-left-6 before:bg-gradient-to-l before:to-transparent focus-visible:ring-inset",
        className,
      )}
      {...props}
    >
      <More />
      <span className="sr-only">More</span>
    </SidebarMenuAction>
  );
}
