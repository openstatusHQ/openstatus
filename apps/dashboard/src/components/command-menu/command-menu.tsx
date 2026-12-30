"use client";

import {
  Command,
  CommandEmpty,
  CommandLoading,
} from "@openstatus/ui/components/ui/command";
import { Dialog } from "@openstatus/ui/components/ui/dialog";
import { useTheme } from "next-themes";
import { usePathname, useRouter } from "next/navigation";
import * as React from "react";

import {
  CommandPaletteContent,
  CommandPaletteInput,
  CommandPaletteInputRow,
  CommandPaletteList,
  CommandPaletteScope,
} from "@/components/content/nav/command-palette";
import { useCopyAgentPrompt } from "@/hooks/use-copy-agent-prompt";
import { scrollToHash } from "@/hooks/use-scroll-to-hash";
import { confirmLeave } from "@/hooks/use-unsaved-guard";
import { switchWorkspace } from "@/lib/workspace-cookie";

import { CommandSheets } from "./command-sheets";
import { GroupView } from "./group-view";
import { currentPageGroup } from "./groups/current-page";
import {
  incidentsGroup,
  maintenancesGroup,
  monitorsGroup,
  playbooksGroup,
  statusPagesGroup,
  statusReportsGroup,
  workspacesGroup,
} from "./groups/entities";
import { incidentScopeGroups } from "./groups/incident-scope";
import { monitorScopeGroups } from "./groups/monitor-scope";
import {
  createGroup,
  helpGroup,
  navigationGroup,
  settingsGroup,
  themeGroup,
} from "./groups/static";
import { statusPageScopeGroups } from "./groups/status-page-scope";
import { useCommandMenu } from "./provider";
import { routeContext } from "./route-context";
import type {
  CommandAction,
  CommandMenuGroup,
  CommandPage,
  CommandSheet,
} from "./types";
import { pageLabel } from "./types";
import { useCommandMenuData } from "./use-command-menu-data";

export function CommandMenu() {
  const { open, setOpen } = useCommandMenu();
  const [search, setSearch] = React.useState("");
  const [pages, setPages] = React.useState<CommandPage[]>([]);
  const [activeSheet, setActiveSheet] = React.useState<CommandSheet | null>(
    null,
  );
  const [mounted, setMounted] = React.useState(false);
  const inputRef = React.useRef<HTMLInputElement>(null);

  const router = useRouter();
  const pathname = usePathname();
  const { resolvedTheme, setTheme } = useTheme();

  const data = useCommandMenuData({ open });
  const { copyPrompt: copyAgentPrompt } = useCopyAgentPrompt(
    "ask",
    "command-menu",
  );

  const page = pages.length > 0 ? pages[pages.length - 1] : null;

  React.useEffect(() => setMounted(true), []);

  React.useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.key === "k" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        setOpen((prev) => !prev);
      }
    };
    document.addEventListener("keydown", down);
    return () => document.removeEventListener("keydown", down);
  }, [setOpen]);

  // Reset scope + query every time the palette opens.
  React.useEffect(() => {
    if (open) {
      setSearch("");
      setPages([]);
    }
  }, [open]);

  const pop = React.useCallback(() => {
    setPages((prev) => prev.slice(0, -1));
    setSearch("");
  }, []);

  const pushPage = (next: CommandPage) => {
    setPages((prev) => [...prev, next]);
    setSearch("");
  };

  const navigate = (href: string) => {
    // not a link, so the unsaved-changes guard cannot see it; a jump within
    // the page leaves nothing behind
    const leaves =
      new URL(href, window.location.href).pathname !== window.location.pathname;
    if (leaves && !confirmLeave()) return;
    router.push(href);
    setOpen(false);
    if (href.includes("#")) scrollToHash(href);
  };

  const openSheet = (next: CommandSheet) => {
    setOpen(false);
    // Defer so the palette Dialog releases focus + scroll lock before the
    // sheet/dialog claims them — otherwise Radix layers fight during overlap.
    setTimeout(() => setActiveSheet(next), 0);
  };

  const dispatch = (action: CommandAction) => {
    switch (action.type) {
      case "navigate":
        navigate(action.href);
        break;
      case "external":
        window.open(action.href, "_blank", "noreferrer");
        setOpen(false);
        break;
      case "sheet":
        openSheet(action.sheet);
        break;
      case "push":
        pushPage(action.page);
        break;
      case "run":
        // Intentionally leaves the palette open (theme toggle, workspace switch).
        action.run();
        break;
    }
  };

  const groups: CommandMenuGroup[] = page
    ? page.type === "monitor"
      ? monitorScopeGroups({ page, monitors: data.monitors })
      : page.type === "incident"
        ? incidentScopeGroups({
            page,
            incidents: data.incidents,
            statusReports: data.statusReports,
          })
        : statusPageScopeGroups({
            page,
            statusReports: data.sortedStatusReports,
            maintenances: data.sortedMaintenances,
          })
    : [
        currentPageGroup({
          context: routeContext(pathname),
          pathname,
          data,
        }),
        incidentsGroup(data.incidents),
        monitorsGroup(data.monitors),
        statusPagesGroup(data.statusPages),
        statusReportsGroup(data.sortedStatusReports),
        maintenancesGroup(data.sortedMaintenances, data.pageTitleById),
        playbooksGroup(data.playbooks),
        navigationGroup(),
        createGroup(data.features),
        settingsGroup(),
        workspacesGroup(data.otherWorkspaces, switchWorkspace),
        helpGroup(() => {
          void copyAgentPrompt();
          setOpen(false);
        }),
        ...(mounted ? [themeGroup(resolvedTheme, setTheme)] : []),
      ].filter((g): g is CommandMenuGroup => g !== null);

  return (
    <>
      <Dialog open={open} onOpenChange={setOpen}>
        <CommandPaletteContent
          title="Command menu"
          onOpenAutoFocus={(e) => {
            e.preventDefault();
            inputRef.current?.focus();
          }}
        >
          <Command
            onKeyDown={(e) => {
              if (e.key === "Backspace" && !search && pages.length > 0) {
                e.preventDefault();
                pop();
              }
            }}
          >
            <CommandPaletteInputRow>
              {page ? (
                <CommandPaletteScope onClear={pop}>
                  {pageLabel(page)}
                </CommandPaletteScope>
              ) : null}
              <CommandPaletteInput
                ref={inputRef}
                value={search}
                onValueChange={setSearch}
                placeholder={
                  page ? "Search actions…" : "Type a command or search…"
                }
              />
            </CommandPaletteInputRow>
            <CommandPaletteList>
              <CommandEmpty>No results found.</CommandEmpty>
              {!page && data.monitors === undefined ? (
                <CommandLoading>Loading…</CommandLoading>
              ) : null}
              {groups.map((group) => (
                <GroupView
                  key={group.key ?? group.heading}
                  group={group}
                  search={search}
                  onAction={dispatch}
                />
              ))}
            </CommandPaletteList>
          </Command>
        </CommandPaletteContent>
      </Dialog>

      <CommandSheets
        active={activeSheet}
        onClose={() => setActiveSheet(null)}
      />
    </>
  );
}
