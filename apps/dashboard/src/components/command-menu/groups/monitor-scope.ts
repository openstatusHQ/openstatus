import type { RouterOutputs } from "@openstatus/api";
import {
  Activity,
  Bell,
  CalendarClock,
  CornerUpRight,
  Eye,
  HeartPulse,
  RotateCcw,
  Settings2,
  Tag,
  Timer,
  TriangleAlert,
} from "lucide-react";

import { MONITOR_TABS } from "@/app/(dashboard)/monitors/[id]/constants";
import type {
  CommandIcon,
  CommandMenuGroup,
  CommandPage,
} from "@/components/command-menu/types";

import { createMaintenanceWindowItem } from "./static";

type Monitor = RouterOutputs["monitor"]["list"][number];

type MonitorEditAnchor = {
  id: string;
  label: string;
  icon: CommandIcon;
  /** Only on heartbeat monitors, or only on the ones we probe. */
  only?: "heartbeat" | "probe";
};

// The cards of the edit page (`forms/monitor/update.tsx`), in page order.
const MONITOR_EDIT_ANCHORS: MonitorEditAnchor[] = [
  { id: "monitor-configuration", label: "Configuration", icon: Settings2 },
  { id: "heartbeat", label: "Ping URL", icon: HeartPulse, only: "heartbeat" },
  {
    id: "response-time",
    label: "Response time thresholds",
    icon: Timer,
    only: "probe",
  },
  { id: "tags", label: "Tags", icon: Tag },
  {
    id: "scheduling-regions",
    label: "Scheduling & regions",
    icon: CalendarClock,
    only: "probe",
  },
  { id: "notifications", label: "Notifications", icon: Bell },
  { id: "retry-policy", label: "Retry policy", icon: RotateCcw, only: "probe" },
  {
    id: "follow-redirects",
    label: "Follow redirects",
    icon: CornerUpRight,
    only: "probe",
  },
  {
    id: "opentelemetry",
    label: "OpenTelemetry",
    icon: Activity,
    only: "probe",
  },
  { id: "visibility", label: "Visibility", icon: Eye, only: "probe" },
  { id: "danger-zone", label: "Danger zone", icon: TriangleAlert },
];

/** The cards this type of monitor has; unknown type, the ones all have. */
export function monitorEditAnchors(jobType: string | undefined) {
  const kind =
    jobType === undefined
      ? undefined
      : jobType === "heartbeat"
        ? "heartbeat"
        : "probe";
  return MONITOR_EDIT_ANCHORS.filter((a) => !a.only || a.only === kind);
}

export function monitorScopeGroups({
  page,
  monitors,
}: {
  page: Extract<CommandPage, { type: "monitor" }>;
  monitors: Monitor[] | undefined;
}): CommandMenuGroup[] {
  const jobType = monitors?.find((m) => m.id === page.id)?.jobType;
  return [
    {
      heading: page.name,
      key: "monitor",
      items: MONITOR_TABS.map((tab) => ({
        value: tab.label,
        label: tab.label,
        icon: tab.icon,
        action: { type: "navigate", href: `/monitors/${page.id}/${tab.value}` },
      })),
    },
    {
      heading: "Actions",
      key: "actions",
      items: [createMaintenanceWindowItem(page.id)],
    },
    {
      // Not "Settings": the tab group above already has a Settings entry.
      heading: "Settings sections",
      key: "sections",
      items: monitorEditAnchors(jobType).map((anchor) => ({
        value: `edit-${anchor.id}`,
        label: anchor.label,
        icon: anchor.icon,
        action: {
          type: "navigate",
          href: `/monitors/${page.id}/edit#${anchor.id}`,
        },
      })),
    },
  ];
}
