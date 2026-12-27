import {
  Account,
  Add,
  AddOn,
  Billing,
  Dark,
  Edit,
  Light,
  Slug,
  Team,
  Theme,
} from "@openstatus/icons";
import { ModelContextProtocolIcon } from "@openstatus/icons/brand";
import type { Feature } from "@openstatus/services";

import type {
  CommandMenuGroup,
  CommandMenuItem,
} from "@/components/command-menu/types";
import { HELP_ASK_AGENT, HELP_LINKS, HELP_SUPPORT } from "@/config/help";
import { NAV_MENU_ITEMS } from "@/config/nav";
import { SETTINGS_TABS } from "@/config/settings";

export function navigationGroup(): CommandMenuGroup {
  return {
    heading: "Navigation",
    items: NAV_MENU_ITEMS.map((item) => ({
      value: item.label,
      label: item.label,
      icon: item.icon,
      keywords: item.keywords,
      action: { type: "navigate", href: item.href },
    })),
  };
}

export function declareIncidentItem(): CommandMenuItem {
  return {
    value: "Create incident",
    label: "Create incident",
    icon: Add,
    keywords: ["declare", "new incident", "outage", "commander", "severity"],
    action: { type: "sheet", sheet: { sheet: "declare-incident" } },
  };
}

export function createStatusReportItem(pageId?: number): CommandMenuItem {
  return {
    value: pageId ? "create-status-report" : "Create status report",
    label: "Create status report",
    icon: Add,
    keywords: ["incident", "announce", "publish"],
    action: { type: "sheet", sheet: { sheet: "status-report", pageId } },
  };
}

export function createMaintenanceItem(pageId?: number): CommandMenuItem {
  return {
    value: pageId ? "create-maintenance" : "Create maintenance",
    label: "Create maintenance",
    icon: Add,
    keywords: ["downtime", "schedule", "announce"],
    action: { type: "sheet", sheet: { sheet: "maintenance", pageId } },
  };
}

/** Internal: pauses checks or alerts. `createMaintenanceItem` is the public one. */
export function createMaintenanceWindowItem(
  monitorId?: number,
): CommandMenuItem {
  return {
    value: monitorId
      ? "create-maintenance-window"
      : "Create maintenance window",
    label: "Create maintenance window",
    icon: Add,
    keywords: ["downtime", "schedule", "pause", "mute", "silence"],
    action: {
      type: "sheet",
      sheet: { sheet: "maintenance-window", monitorId },
    },
  };
}

type ReportRef = { id: number; title: string; status: string };

export function addStatusReportUpdateItem(report: ReportRef): CommandMenuItem {
  return {
    value: `add-update-${report.id}`,
    label: `Add update to ${report.title}`,
    icon: Add,
    keywords: ["update", "status report update", report.title],
    action: {
      type: "sheet",
      sheet: { sheet: "status-report-update", reportId: report.id },
    },
  };
}

export function statusReportItem(
  report: ReportRef & { pageId: number | null },
): CommandMenuItem {
  return {
    value: `status-report-${report.id}`,
    label: report.title,
    description: report.status,
    keywords: [report.title, report.status],
    action: {
      type: "navigate",
      href: `/status-pages/${report.pageId}/status-reports/${report.id}`,
    },
  };
}

export function createGroup(features?: readonly Feature[]): CommandMenuGroup {
  const alerts = features?.includes("alerts") ?? false;
  return {
    heading: "Create",
    items: [
      declareIncidentItem(),
      ...(alerts
        ? [
            {
              value: "Create alert source",
              label: "Create alert source",
              icon: Add,
              keywords: ["alertmanager", "grafana", "sentry", "ingest"],
              action: { type: "sheet", sheet: { sheet: "alert-source" } },
            } satisfies CommandMenuItem,
          ]
        : []),
      {
        value: "Create monitor",
        label: "Create monitor",
        icon: Add,
        keywords: ["new monitor"],
        action: { type: "navigate", href: "/monitors/create" },
      },
      {
        value: "Create status page",
        label: "Create status page",
        icon: Add,
        keywords: ["new page"],
        action: { type: "navigate", href: "/status-pages/create" },
      },
      createStatusReportItem(),
      createMaintenanceItem(),
      createMaintenanceWindowItem(),
      {
        // a channel starts with its provider, picked on the page
        value: "Create notification channel",
        label: "Create notification channel",
        icon: Add,
        keywords: ["notifier", "alert", "slack", "email", "pagerduty"],
        action: { type: "navigate", href: "/notifications#notifier-channels" },
      },
      {
        value: "Create private location",
        label: "Create private location",
        icon: Add,
        keywords: ["probe", "region", "self-hosted"],
        action: { type: "sheet", sheet: { sheet: "private-location" } },
      },
      {
        value: "Create playbook",
        label: "Create playbook",
        icon: Add,
        keywords: ["runbook", "agent"],
        action: { type: "sheet", sheet: { sheet: "playbook" } },
      },
      {
        value: "Create API key",
        label: "Create API key",
        icon: Add,
        keywords: ["token", "terraform", "cli"],
        action: { type: "sheet", sheet: { sheet: "api-key" } },
      },
      {
        value: "Create webhook endpoint",
        label: "Create webhook endpoint",
        icon: Add,
        keywords: ["add webhook", "events"],
        action: { type: "sheet", sheet: { sheet: "webhook" } },
      },
      {
        value: "Invite team member",
        label: "Invite team member",
        icon: Add,
        keywords: ["add member", "invitation", "user"],
        action: { type: "navigate", href: "/settings/general#team-members" },
      },
    ],
  };
}

// Deep-links into settings cards via anchor ids. Icons are only used here, so
// they live with the command menu rather than a shared config.
const SETTINGS_ANCHORS: CommandMenuItem[] = [
  {
    value: "Team members",
    label: "Team members",
    icon: Team,
    keywords: ["invite", "member"],
    action: { type: "navigate", href: "/settings/general#team-members" },
  },
  {
    value: "Workspace slug",
    label: "Workspace slug",
    icon: Slug,
    action: { type: "navigate", href: "/settings/general#workspace-slug" },
  },
  {
    value: "Workspace name",
    label: "Workspace name",
    icon: Edit,
    keywords: ["rename"],
    action: { type: "navigate", href: "/settings/general#workspace-name" },
  },
  {
    value: "Appearance",
    label: "Appearance",
    icon: Theme,
    keywords: ["theme", "dark mode"],
    action: { type: "navigate", href: "/settings/account#appearance" },
  },
  {
    value: "Personal information",
    label: "Personal information",
    icon: Account,
    keywords: ["profile", "name", "email"],
    action: {
      type: "navigate",
      href: "/settings/account#personal-information",
    },
  },
  {
    value: "Plans",
    label: "Plans",
    icon: Billing,
    keywords: ["upgrade", "pricing", "subscription"],
    action: { type: "navigate", href: "/settings/billing#plans" },
  },
  {
    value: "Add-ons",
    label: "Add-ons",
    icon: AddOn,
    keywords: ["addon", "extra", "limits"],
    action: { type: "navigate", href: "/settings/billing#add-ons" },
  },
  {
    value: "Connected apps",
    label: "Connected apps",
    icon: ModelContextProtocolIcon,
    keywords: ["mcp", "oauth", "claude", "cursor"],
    action: { type: "navigate", href: "/settings/integrations#connected-apps" },
  },
];

export function settingsGroup(): CommandMenuGroup {
  return {
    heading: "Settings",
    // cmdk never matches the heading, so "settings" lives on every item
    items: [
      ...SETTINGS_TABS.map((tab) => ({
        value: tab.label,
        label: tab.label,
        icon: tab.icon,
        keywords: tab.keywords,
        action: { type: "navigate" as const, href: tab.href },
      })),
      ...SETTINGS_ANCHORS,
    ].map((item) => ({
      ...item,
      keywords: ["settings", ...(item.keywords ?? [])],
    })),
  };
}

export function helpGroup(askAgent: () => void): CommandMenuGroup {
  return {
    heading: "Get help",
    items: [
      {
        value: HELP_SUPPORT.label,
        label: HELP_SUPPORT.label,
        icon: HELP_SUPPORT.icon,
        keywords: HELP_SUPPORT.keywords,
        action: { type: "sheet", sheet: { sheet: "support" } },
      },
      {
        value: HELP_ASK_AGENT.label,
        label: HELP_ASK_AGENT.label,
        icon: HELP_ASK_AGENT.icon,
        keywords: HELP_ASK_AGENT.keywords,
        action: { type: "run", run: askAgent },
      },
      ...HELP_LINKS.map((link) => ({
        value: link.label,
        label: link.label,
        icon: link.icon,
        keywords: link.keywords,
        action: { type: "external" as const, href: link.href },
      })),
    ],
  };
}

export function themeGroup(
  resolvedTheme: string | undefined,
  setTheme: (t: string) => void,
): CommandMenuGroup {
  const target = resolvedTheme === "dark" ? "light" : "dark";
  return {
    heading: "Theme",
    items: [
      {
        value: "toggle-theme",
        label: `Switch to ${target} theme`,
        icon: resolvedTheme === "dark" ? Light : Dark,
        keywords: ["dark", "light", "appearance"],
        action: { type: "run", run: () => setTheme(target) },
      },
    ],
  };
}
