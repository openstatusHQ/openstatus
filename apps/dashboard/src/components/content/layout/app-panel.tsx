"use client";

import { Sidebar as SidebarIcon } from "@openstatus/icons";
import { Button } from "@openstatus/ui/components/ui/button";
import { Kbd, KbdGroup } from "@openstatus/ui/components/ui/kbd";
import {
  Sheet,
  SheetDescription,
  SheetTitle,
} from "@openstatus/ui/components/ui/sheet";
import { Tooltip, TooltipTrigger } from "@openstatus/ui/components/ui/tooltip";
import { cn } from "@openstatus/ui/lib/utils";
import { usePathname } from "next/navigation";
import * as React from "react";

import { TooltipContentShortcut } from "@/components/common/overlay/tooltip-shortcut";
import { AppSheetContent } from "@/components/content/layout/app-sheet";
import { useHydrated } from "@/hooks/use-hydrated";
import { useSsrMediaQuery } from "@/hooks/use-ssr-media-query";
import {
  APP_PANEL_COOKIE_MAX_AGE,
  APP_PANEL_VIEWS,
  type AppPanelView,
  appPanelCookie,
} from "@/lib/app-panel-cookie";

const SHORTCUT = "]";
/** Docked from here up (Tailwind `xl`); below, the panel is a sheet. */
const DOCKED_QUERY = "(min-width: 80rem)";
/** How long `data-app-panel-motion` stays on `<html>`; longer than the transition. */
const MOTION_MS = 300;

type Registration = { view: AppPanelView; title: string };

type AppPanelContextValue = {
  open: Record<AppPanelView, boolean>;
  sheetOpen: boolean;
  setSheetOpen: (open: boolean) => void;
  docked: boolean;
  panel: Registration | null;
  register: (panel: Registration) => () => void;
  toggle: () => void;
};

const AppPanelContext = React.createContext<AppPanelContextValue | null>(null);

function useAppPanelContext() {
  const context = React.useContext(AppPanelContext);
  if (!context) {
    throw new Error("AppPanel parts must be used within AppPanelProvider.");
  }
  return context;
}

export function AppPanelProvider({
  defaultOpen,
  children,
}: {
  /** From the cookies; a view left out starts at its default. */
  defaultOpen?: Partial<Record<AppPanelView, boolean>>;
  children: React.ReactNode;
}) {
  const [open, setOpen] = React.useState<Record<AppPanelView, boolean>>({
    ...APP_PANEL_VIEWS,
    ...defaultOpen,
  });
  const [sheetOpen, setSheetOpen] = React.useState(false);
  const [panel, setPanel] = React.useState<Registration | null>(null);
  // the server and the hydrating render assume docked: below xl, CSS hides it
  const docked = useSsrMediaQuery(DOCKED_QUERY, true);
  const pathname = usePathname();

  // never leave a sheet open across the breakpoint or a navigation;
  // adjusted while rendering, so a stale sheet never paints
  const sheetKey = `${docked}:${pathname}`;
  const [openedFor, setOpenedFor] = React.useState(sheetKey);
  if (openedFor !== sheetKey) {
    setOpenedFor(sheetKey);
    if (sheetOpen) setSheetOpen(false);
  }

  const register = React.useCallback((next: Registration) => {
    setPanel(next);
    // by identity: a late cleanup from the page being left must not drop
    // the same view just registered by the page arriving
    return () => setPanel((current) => (current === next ? null : current));
  }, []);

  const motionTimer = React.useRef(0);
  const view = panel?.view ?? null;
  const toggle = React.useCallback(() => {
    if (!view) return;
    if (!docked) {
      setSheetOpen((value) => !value);
      return;
    }
    // transitions only for a toggle, never for a page that mounts a panel
    const root = document.documentElement;
    root.dataset.appPanelMotion = "";
    window.clearTimeout(motionTimer.current);
    motionTimer.current = window.setTimeout(
      () => delete root.dataset.appPanelMotion,
      MOTION_MS,
    );
    // a control that hides once the panel docks ("More +N" in the closed-only
    // line) hands focus to the panel; one that stays (the header toggle, the
    // shortcut) keeps it
    const before = document.activeElement as HTMLElement | null;
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        const panel = document.querySelector<HTMLElement>(
          '[data-slot="app-panel"][data-state="open"]',
        );
        if (!panel || !before || before === document.body) return;
        // a hidden element loses focus to <body>; anything else moved it on purpose
        const active = document.activeElement;
        if (active !== before && active !== document.body) return;
        // the closed-only line eases out: still visible now, gone in a moment
        const leaving = before.closest('[data-slot="app-panel-closed-only"]');
        if (before.isConnected && before.checkVisibility() && !leaving) return;
        panel.focus({ preventScroll: true });
      }),
    );
    setOpen((current) => {
      const value = !current[view];
      document.cookie = `${appPanelCookie(view)}=${value}; path=/; max-age=${APP_PANEL_COOKIE_MAX_AGE}`;
      return { ...current, [view]: value };
    });
  }, [view, docked]);

  React.useEffect(() => {
    if (!view) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== SHORTCUT || !(event.metaKey || event.ctrlKey)) return;
      // AltGr reports ctrl+alt: there "]" is a character being typed
      if (event.altKey) return;
      event.preventDefault();
      if (event.repeat) return;
      toggle();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [view, toggle]);

  const value = React.useMemo<AppPanelContextValue>(
    () => ({
      open,
      sheetOpen,
      setSheetOpen,
      docked,
      panel,
      register,
      toggle,
    }),
    [open, sheetOpen, docked, panel, register, toggle],
  );

  return (
    <AppPanelContext.Provider value={value}>
      {children}
    </AppPanelContext.Provider>
  );
}

export function useAppPanel() {
  const { panel, open, sheetOpen, docked, toggle } = useAppPanelContext();
  return {
    /** Whether the panel is showing: docked and open, or the sheet is open. */
    open: panel ? (docked ? open[panel.view] : sheetOpen) : false,
    toggle,
  };
}

/** Docked from xl up, a sheet below. No positioned ancestor between it and the card. */
export function AppPanel({
  view,
  title,
  heading = title,
  actions,
  footer,
  children,
}: {
  /** Which screen this is; each view remembers whether its panel is open. */
  view: AppPanelView;
  title: string;
  /** What the sheet's header reads, where it is more specific than `title`. */
  heading?: string;
  /** Actions in the sheet's header, before its toggle. The docked panel has no header: show them in the content there. */
  actions?: React.ReactNode;
  footer?: React.ReactNode;
  children: React.ReactNode;
}) {
  const { open, sheetOpen, setSheetOpen, docked, register } =
    useAppPanelContext();
  const hydrated = useHydrated();
  const isOpen = open[view];

  React.useEffect(() => register({ view, title }), [register, view, title]);

  // one copy at a time after hydration: docked from xl up, the sheet below
  const showDocked = !hydrated || docked;

  return (
    <>
      <aside
        data-slot="app-panel"
        data-app-panel-moves
        data-view={view}
        data-state={isOpen ? "open" : "closed"}
        aria-label={title}
        inert={!isOpen}
        tabIndex={-1}
        className="bg-background top-app-header hairline-l absolute right-0 bottom-0 z-10 hidden w-(--app-panel-width) flex-col outline-none data-[state=closed]:invisible data-[state=closed]:translate-x-full xl:flex"
      >
        {showDocked ? (
          <AppPanelBody footer={footer}>{children}</AppPanelBody>
        ) : null}
      </aside>
      {hydrated && !docked ? (
        <Sheet open={sheetOpen} onOpenChange={setSheetOpen}>
          <AppSheetContent
            // focus the sheet, not its first control: a focused toggle
            // would open its tooltip over the title
            onOpenAutoFocus={(event) => {
              event.preventDefault();
              (event.currentTarget as HTMLElement | null)?.focus();
            }}
            // back to the header's toggle, whichever way the sheet closed
            onCloseAutoFocus={(event) => {
              const trigger = document.querySelector<HTMLElement>(
                '[data-slot="app-panel-trigger"]',
              );
              if (!trigger) return;
              event.preventDefault();
              trigger.focus();
            }}
            // the stock close button gives way to the toggle, on the header's spot
            className="w-(--app-panel-sheet-width) max-w-none gap-0 p-0 sm:max-w-none [&>button]:hidden"
          >
            <div className="hairline-b h-app-header flex shrink-0 items-center gap-2 pr-2 pl-4">
              <SheetTitle className="min-w-0 flex-1 truncate text-sm font-medium">
                {heading}
              </SheetTitle>
              <SheetDescription className="sr-only">
                {title} of this page
              </SheetDescription>
              {actions}
              <AppPanelToggle
                expanded
                label={toggleLabel({ title })}
                onClick={() => setSheetOpen(false)}
              />
            </div>
            <AppPanelBody footer={footer}>{children}</AppPanelBody>
          </AppSheetContent>
        </Sheet>
      ) : null}
    </>
  );
}

function AppPanelBody({
  footer,
  children,
}: {
  footer?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <>
      <div
        data-slot="app-panel-content"
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain"
      >
        {/* 4px on top centres the first heading on the tabs row beside it */}
        <div className="flex flex-col gap-4 px-4 pt-1 pb-4">{children}</div>
      </div>
      {footer ? (
        <div data-slot="app-panel-footer" className="hairline-t shrink-0 p-2">
          {footer}
        </div>
      ) : null}
    </>
  );
}

/** Named after the panel ("Toggle properties", "Toggle monitor"), never the nav's "Toggle sidebar". */
function toggleLabel({ title }: Pick<Registration, "title">) {
  return `Toggle ${title.toLowerCase()}`;
}

function AppPanelToggle({
  expanded,
  label,
  onClick,
  ...props
}: Omit<React.ComponentProps<typeof Button>, "children"> & {
  expanded: boolean | undefined;
  label: string;
}) {
  const text = label;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          aria-label={text}
          aria-expanded={expanded}
          onClick={onClick}
          {...props}
          className={cn(
            "text-muted-foreground hover:text-foreground size-7 shrink-0",
            props.className,
          )}
        >
          <SidebarIcon />
        </Button>
      </TooltipTrigger>
      <TooltipContentShortcut side="left">
        {text}
        <KbdGroup>
          <Kbd>⌘</Kbd>
          <Kbd>{SHORTCUT}</Kbd>
        </KbdGroup>
      </TooltipContentShortcut>
    </Tooltip>
  );
}

/** The header's toggle; CSS shows it only while the card holds a panel. */
export function AppPanelTrigger() {
  const { panel, open, sheetOpen, docked, toggle } = useAppPanelContext();
  return (
    <AppPanelToggle
      data-slot="app-panel-trigger"
      label={panel ? toggleLabel(panel) : "Toggle panel"}
      expanded={panel ? (docked ? open[panel.view] : sheetOpen) : undefined}
      onClick={toggle}
    />
  );
}

/**
 * Shown only while the docked panel is not: closed, or below xl. CSS-only.
 * It collapses as a grid row, so a toggle can ease it; set
 * `--app-panel-closed-gap` to the parent's gap for that to close with it.
 */
export function AppPanelClosedOnly({
  className,
  children,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="app-panel-closed-only"
      className={cn("grid min-w-0 grid-cols-1", className)}
      {...props}
    >
      <div data-slot="app-panel-closed-only-content" className="min-h-0">
        {children}
      </div>
    </div>
  );
}
