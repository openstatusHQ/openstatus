import NextLink from "next/link";

import { cn } from "../../../lib/utils";

// A group header and its direct pages share one indent level; descending into a
// nested chapter steps in by one. Top sections and their pages stay flat at 0.
const rowIndent = (depth: number) => ({
  paddingLeft: `${0.5 + depth * 0.75}rem`,
});

const ROW =
  "ease text-muted-foreground hover:bg-muted hover:text-foreground block py-2 transition-colors duration-150 motion-reduce:transition-none";

export function NavListRoot({
  className,
  ...props
}: React.ComponentProps<"nav">) {
  return (
    <nav
      data-slot="nav-list-root"
      className={cn("flex flex-col gap-1 text-sm", className)}
      {...props}
    />
  );
}

/** A titled block in a side rail: the table of contents, feedback, ask AI. */
export function NavListSection({
  as: Tag = "div",
  className,
  ...props
}: React.ComponentProps<"div"> & { as?: "div" | "nav" }) {
  return (
    <Tag
      data-slot="nav-list-section"
      className={cn("text-sm", className)}
      {...props}
    />
  );
}

export function NavListHeading({
  className,
  ...props
}: React.ComponentProps<"p">) {
  return (
    <p
      data-slot="nav-list-heading"
      className={cn("text-foreground py-2 font-mono font-medium", className)}
      {...props}
    />
  );
}

export function NavList(props: React.ComponentProps<"ul">) {
  return <ul data-slot="nav-list" {...props} />;
}

export function NavListItem(props: React.ComponentProps<"li">) {
  return <li data-slot="nav-list-item" {...props} />;
}

export function NavListGroup(props: React.ComponentProps<"div">) {
  return <div data-slot="nav-list-group" {...props} />;
}

export function NavListGroupTrigger({
  className,
  open,
  depth = 0,
  children,
  ...props
}: React.ComponentProps<"button"> & { open: boolean; depth?: number }) {
  return (
    <button
      type="button"
      data-slot="nav-list-group-trigger"
      data-state={open ? "open" : "closed"}
      className={cn(
        "group ease text-foreground hover:bg-muted flex w-full items-center justify-between py-2 pr-2 transition-colors duration-150 motion-reduce:transition-none",
        className,
      )}
      style={rowIndent(depth)}
      {...props}
    >
      <span className="font-mono font-medium">{children}</span>
      <span
        className="text-muted-foreground group-hover:text-foreground group-data-[state=open]:text-foreground relative top-[1px] shrink-0 origin-center text-[10px] transition duration-300 group-data-[state=open]:rotate-180 motion-reduce:transition-none"
        aria-hidden="true"
      >
        ▲
      </span>
    </button>
  );
}

export function NavListGroupContent({
  className,
  open,
  children,
  ...props
}: React.ComponentProps<"div"> & { open: boolean }) {
  return (
    <div
      data-slot="nav-list-group-content"
      className={cn(
        "grid transition-[grid-template-rows] duration-200 ease-out motion-reduce:transition-none",
        open ? "grid-rows-[1fr]" : "grid-rows-[0fr]",
        className,
      )}
      {...props}
    >
      <div className="overflow-hidden">{children}</div>
    </div>
  );
}

export function NavListLink({
  className,
  active,
  depth = 0,
  ...props
}: React.ComponentProps<typeof NextLink> & {
  active?: boolean;
  depth?: number;
}) {
  return (
    <NextLink
      data-slot="nav-list-link"
      className={cn(
        ROW,
        "pr-2",
        active && "bg-muted text-foreground",
        className,
      )}
      style={rowIndent(depth)}
      {...props}
    />
  );
}

export function NavListExternalLink({
  className,
  depth = 0,
  ...props
}: React.ComponentProps<"a"> & { depth?: number }) {
  return (
    <a
      data-slot="nav-list-link"
      target="_blank"
      rel="noopener noreferrer"
      className={cn(ROW, "pr-2", className)}
      style={rowIndent(depth)}
      {...props}
    />
  );
}

/** An in-page heading link. `level` is the heading level it points at. */
export function NavListAnchor({
  className,
  active,
  level,
  ...props
}: React.ComponentProps<"a"> & { active?: boolean; level: number }) {
  return (
    <a
      data-slot="nav-list-anchor"
      className={cn(
        ROW,
        "break-words",
        level === 2 ? "pl-2" : "pl-4",
        active && "bg-muted text-foreground",
        className,
      )}
      {...props}
    />
  );
}
