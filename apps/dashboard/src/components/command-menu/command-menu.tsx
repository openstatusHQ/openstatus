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
import { CreateApiKeyDialog } from "@/components/forms/api-key/dialog";
import { FormSheetMaintenanceWindowCreate } from "@/components/forms/maintenance-window/sheet-create";
import { FormSheetMaintenanceCreate } from "@/components/forms/maintenance/sheet-create";
import { FormSheetPlaybookCreate } from "@/components/forms/playbook/sheet-create";
import { FormSheetPrivateLocationCreate } from "@/components/forms/private-location/sheet-create";
import { FormSheetStatusReportUpdateCreate } from "@/components/forms/status-report-update/sheet-create";
import { FormSheetStatusReportCreate } from "@/components/forms/status-report/sheet-create";
import { FormSheetSubscriberCreate } from "@/components/forms/subscriber/sheet-create";
import { FormDialogSupportContact } from "@/components/forms/support-contact/dialog";
import { CreateWebhookEndpointSheet } from "@/components/forms/webhook-endpoint/sheet";
import { DeclareIncidentButton } from "@/components/incidents/declare-incident-button";
import { useCopyAgentPrompt } from "@/hooks/use-copy-agent-prompt";
import { scrollToHash } from "@/hooks/use-scroll-to-hash";
import { switchWorkspace } from "@/lib/workspace-cookie";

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

  const closeSheet = (next: boolean) => {
    if (!next) setActiveSheet(null);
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
        createGroup(),
        settingsGroup(),
        workspacesGroup(data.otherWorkspaces, switchWorkspace),
        helpGroup(() => {
          void copyAgentPrompt();
          setOpen(false);
        }),
        ...(mounted ? [themeGroup(resolvedTheme, setTheme)] : []),
      ].filter((g): g is CommandMenuGroup => g !== null);

  const reportForUpdate =
    activeSheet?.sheet === "status-report-update"
      ? data.statusReports?.find((r) => r.id === activeSheet.reportId)
      : undefined;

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

      <FormSheetStatusReportCreate
        open={activeSheet?.sheet === "status-report"}
        onOpenChange={(o) =>
          setActiveSheet(o ? { sheet: "status-report" } : null)
        }
        defaultPageId={
          activeSheet?.sheet === "status-report"
            ? activeSheet.pageId
            : undefined
        }
      />
      <FormSheetMaintenanceCreate
        open={activeSheet?.sheet === "maintenance"}
        onOpenChange={(o) =>
          setActiveSheet(o ? { sheet: "maintenance" } : null)
        }
        defaultPageId={
          activeSheet?.sheet === "maintenance" ? activeSheet.pageId : undefined
        }
      />
      <FormDialogSupportContact
        open={activeSheet?.sheet === "support"}
        onOpenChange={(o) => setActiveSheet(o ? { sheet: "support" } : null)}
      />
      {/* Stay mounted: both show a secret once their form has closed. */}
      <CreateApiKeyDialog
        open={activeSheet?.sheet === "api-key"}
        onOpenChange={closeSheet}
      />
      <CreateWebhookEndpointSheet
        open={activeSheet?.sheet === "webhook"}
        onOpenChange={closeSheet}
      />
      {/* Mounted on demand, like the ones below: they fetch as they render. */}
      {activeSheet?.sheet === "maintenance-window" ? (
        <FormSheetMaintenanceWindowCreate
          open
          onOpenChange={closeSheet}
          defaultMonitorId={activeSheet.monitorId}
        />
      ) : null}
      {activeSheet?.sheet === "subscriber" ? (
        <FormSheetSubscriberCreate
          open
          onOpenChange={closeSheet}
          pageId={activeSheet.pageId}
        />
      ) : null}
      {activeSheet?.sheet === "private-location" ? (
        <FormSheetPrivateLocationCreate open onOpenChange={closeSheet} />
      ) : null}
      {activeSheet?.sheet === "playbook" ? (
        <FormSheetPlaybookCreate open onOpenChange={closeSheet} />
      ) : null}
      {activeSheet?.sheet === "declare-incident" ? (
        <DeclareIncidentButton open onOpenChange={closeSheet} />
      ) : null}
      {reportForUpdate ? (
        <FormSheetStatusReportUpdateCreate
          report={reportForUpdate}
          open={activeSheet?.sheet === "status-report-update"}
          onOpenChange={closeSheet}
        />
      ) : null}
    </>
  );
}
