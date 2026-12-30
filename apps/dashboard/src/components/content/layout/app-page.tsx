import { Button } from "@openstatus/ui/components/ui/button";
import {
  SidebarInset,
  SidebarProvider,
} from "@openstatus/ui/components/ui/sidebar";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@openstatus/ui/components/ui/tooltip";
import { cn } from "@openstatus/ui/lib/utils";

export { AppPageMain } from "./app-page-main";

/** Below md the document scrolls; from md up `AppPageMain` scrolls inside the card. */
export function AppShell({
  className,
  style,
  ...props
}: React.ComponentProps<typeof SidebarProvider>) {
  return (
    <SidebarProvider
      className={cn(
        "bg-(--shell) md:h-dvh md:min-h-0 md:overflow-clip",
        className,
      )}
      style={
        {
          "--sidebar-width": "15rem",
          "--sidebar-width-icon": "3rem",
          ...style,
        } as React.CSSProperties
      }
      {...props}
    />
  );
}

/**
 * `AppPanel` docks against this box: nothing between them may be positioned.
 * `overflow-clip`, not `hidden`: a hidden box stays scrollable by script.
 */
export function AppShellCard({
  className,
  ...props
}: React.ComponentProps<typeof SidebarInset>) {
  return (
    <SidebarInset
      className={cn(
        "md:my-2 md:mr-2 md:min-h-0 md:overflow-clip md:rounded-xl md:shadow-(--shell-card-shadow)",
        className,
      )}
      {...props}
    />
  );
}

/** The root of a route layout: header, tabs and `AppPageMain`. */
export function AppPage({
  children,
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="app-page"
      className={cn("flex min-h-0 flex-1 flex-col", className)}
      {...props}
    >
      {children}
    </div>
  );
}

/** The row of controls on the right of the app header. */
export function AppPageActions({
  children,
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="app-page-actions"
      className={cn("flex items-center gap-2 text-sm", className)}
      {...props}
    >
      {children}
    </div>
  );
}

/** An item of `AppPageActions` that only shows on wide screens. */
export function AppPageActionsStatus({
  children,
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="app-page-actions-status"
      className={cn(
        "text-muted-foreground hidden pl-1.5 font-medium lg:inline-block",
        className,
      )}
      {...props}
    >
      {children}
    </div>
  );
}

const actionClassName = "group h-7 w-7";
const actionIconClassName = "text-muted-foreground group-hover:text-foreground";

/** Icon-only header control with a tooltip; a link when it has an `href`. */
export function AppPageAction({
  label,
  icon: Glyph,
  href,
  onClick,
}: {
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  href?: string;
  onClick?: () => void;
}) {
  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger asChild>
          {href ? (
            <Button
              variant="ghost"
              size="sm"
              className={actionClassName}
              asChild
            >
              <a
                href={href}
                target="_blank"
                rel="noreferrer"
                aria-label={label}
              >
                <Glyph className={cn(actionIconClassName, "h-4 w-4")} />
              </a>
            </Button>
          ) : (
            <Button
              variant="ghost"
              size="icon"
              className={actionClassName}
              type="button"
              aria-label={label}
              onClick={onClick}
            >
              <Glyph className={actionIconClassName} />
            </Button>
          )}
        </TooltipTrigger>
        <TooltipContent>{label}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}

/** A page pinned to the space below the header and tabs; its children own their scroll. */
export function AppPageFixed({
  children,
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="app-page-fixed"
      className={cn(
        "relative flex h-[calc(100svh-var(--spacing-app-header)-var(--spacing-app-tabs))] w-full flex-col overflow-hidden md:h-full",
        className,
      )}
      {...props}
    >
      {children}
    </div>
  );
}
