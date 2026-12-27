import type { RouterOutputs } from "@openstatus/api";
import {
  Add,
  Clock,
  CustomTheme,
  Globe,
  Language,
  Link,
  Lock,
  Send,
  Settings,
  Theme,
  Warning,
} from "@openstatus/icons";

import { STATUS_PAGE_TABS } from "@/app/(dashboard)/status-pages/[id]/constants";
import type {
  CommandMenuGroup,
  CommandMenuItem,
  CommandPage,
} from "@/components/command-menu/types";
import { formatDateTimeWithYear } from "@/lib/formatter";

import {
  addStatusReportUpdateItem,
  createMaintenanceItem,
  createStatusReportItem,
  statusReportItem,
} from "./static";

export const STATUS_PAGE_EDIT_ANCHORS = [
  { id: "general", label: "General", icon: Settings },
  { id: "custom-domain", label: "Custom domain", icon: Globe },
  { id: "links", label: "Links", icon: Link },
  { id: "appearance", label: "Appearance", icon: Theme },
  { id: "custom-theme", label: "Custom theme", icon: CustomTheme },
  { id: "locales", label: "Locales", icon: Language },
  { id: "timezone", label: "Time zone", icon: Clock },
  {
    id: "subscription-channels",
    label: "Subscription channels",
    icon: Send,
  },
  { id: "page-access", label: "Page access", icon: Lock },
  { id: "danger-zone", label: "Danger zone", icon: Warning },
];

type StatusReport = RouterOutputs["statusReport"]["list"][number];
type Maintenance = RouterOutputs["maintenance"]["list"][number];

export function statusPageScopeGroups({
  page,
  statusReports,
  maintenances,
}: {
  page: Extract<CommandPage, { type: "status-page" }>;
  statusReports: StatusReport[] | undefined;
  maintenances: Maintenance[] | undefined;
}): CommandMenuGroup[] {
  const pageReports = statusReports?.filter((r) => r.pageId === page.id) ?? [];
  const unresolvedReports = pageReports.filter((r) => r.status !== "resolved");
  const pageMaintenances =
    maintenances?.filter((m) => m.pageId === page.id) ?? [];

  const actionItems: CommandMenuItem[] = [
    createStatusReportItem(page.id),
    createMaintenanceItem(page.id),
    {
      value: "create-subscriber",
      label: "Create subscriber",
      icon: Add,
      keywords: ["add", "subscription", "email", "webhook"],
      action: {
        type: "sheet",
        sheet: { sheet: "subscriber", pageId: page.id },
      },
    },
    ...unresolvedReports.map(addStatusReportUpdateItem),
  ];

  return [
    { heading: "Actions", key: "actions", items: actionItems },
    {
      heading: "Status reports",
      items: pageReports.map(statusReportItem),
    },
    {
      heading: "Maintenances",
      items: pageMaintenances.map((m) => ({
        value: `maintenance-${m.id}`,
        label: m.title,
        description: formatDateTimeWithYear(m.from),
        keywords: [m.title],
        action: {
          type: "navigate",
          href: `/status-pages/${page.id}/maintenances/${m.id}`,
        },
      })),
    },
    {
      heading: "Pages",
      key: "pages",
      items: STATUS_PAGE_TABS.map((tab) => ({
        value: tab.label,
        label: tab.label,
        icon: tab.icon,
        action: {
          type: "navigate",
          href: `/status-pages/${page.id}/${tab.value}`,
        },
      })),
    },
    {
      // Not "Settings": the tab group above already has a Settings entry.
      heading: "Settings sections",
      key: "sections",
      items: STATUS_PAGE_EDIT_ANCHORS.map((anchor) => ({
        value: `edit-${anchor.id}`,
        label: anchor.label,
        icon: anchor.icon,
        action: {
          type: "navigate",
          href: `/status-pages/${page.id}/edit#${anchor.id}`,
        },
      })),
    },
  ];
}
