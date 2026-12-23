import { More } from "@openstatus/icons";
import { Button } from "@openstatus/ui/components/ui/button";
import { cn } from "@openstatus/ui/lib/utils";
import NextLink from "next/link";

export function SidebarPanelEmpty({
  className,
  ...props
}: React.ComponentProps<"p">) {
  return (
    <p
      data-slot="sidebar-panel-empty"
      className={cn("text-muted-foreground text-sm leading-8", className)}
      {...props}
    />
  );
}

export function SidebarPanelList({ children }: { children: React.ReactNode }) {
  return (
    <ul data-slot="sidebar-panel-list" className="flex flex-col gap-px">
      {children}
    </ul>
  );
}

/**
 * Owns the row's fill as `--row`: the action is a sibling of the button, so a
 * `hover:` on the button alone would drop while the pointer is on the action.
 */
export function SidebarPanelListItem({
  className,
  ...props
}: React.ComponentProps<"li">) {
  return (
    <li
      data-slot="sidebar-panel-list-item"
      className={cn(
        "group/item relative [--row:var(--background)] hover:[--row:var(--accent)] has-data-[active=true]:[--row:var(--accent)] has-data-[state=open]:[--row:var(--accent)] has-[:focus-visible]:[--row:var(--accent)]",
        className,
      )}
      {...props}
    />
  );
}

const listButton =
  "bg-(--row) focus-visible:ring-ring/50 data-[active=true]:text-foreground text-muted-foreground hover:text-foreground flex h-8 w-full min-w-0 items-center gap-2 rounded-md px-2 text-left text-sm outline-none focus-visible:ring-3 focus-visible:ring-inset [&_svg]:shrink-0";

export function SidebarPanelListButton({
  href,
  active,
  children,
}: {
  href?: string;
  active?: boolean;
  children: React.ReactNode;
}) {
  return href ? (
    <NextLink
      href={href}
      data-active={active}
      aria-current={active ? "page" : undefined}
      className={listButton}
    >
      {children}
    </NextLink>
  ) : (
    <button type="button" data-active={active} className={listButton}>
      {children}
    </button>
  );
}

/**
 * Hover-revealed `…` of a list row. A solid backdrop with a gradient to its
 * left covers the row's meta, both in the row's own fill.
 */
export function SidebarPanelListAction({
  className,
  ...props
}: Omit<React.ComponentProps<"button">, "children">) {
  return (
    <button
      type="button"
      data-slot="sidebar-panel-list-action"
      className={cn(
        "text-muted-foreground hover:text-foreground focus-visible:ring-ring/50 absolute top-1 right-1 flex size-6 items-center justify-center rounded-md bg-(--row) outline-none before:absolute before:inset-y-0 before:right-full before:w-6 before:bg-gradient-to-l before:from-(--row) before:to-transparent focus-visible:ring-3 pointer-fine:opacity-0 pointer-fine:group-hover/item:opacity-100 pointer-fine:group-has-[:focus-visible]/item:opacity-100 pointer-fine:data-[state=open]:opacity-100 [&_svg]:size-4",
        className,
      )}
      {...props}
    >
      <More />
      <span className="sr-only">More</span>
    </button>
  );
}

export function SidebarPanelFooterButton({
  className,
  ...props
}: React.ComponentProps<typeof Button>) {
  return (
    <Button
      data-slot="sidebar-panel-footer-button"
      variant="ghost"
      size="sm"
      className={cn(
        // 8px in: the icon sits on the panel's label edge
        "text-muted-foreground hover:text-foreground w-full justify-start px-2 has-[>svg]:px-2 pointer-coarse:[&_kbd]:hidden",
        className,
      )}
      {...props}
    />
  );
}
