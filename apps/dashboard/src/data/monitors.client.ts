import type { monitorStatus } from "@openstatus/db/src/schema/monitors/constants";
import {
  Api,
  Settings,
  Copy,
  Duplicate,
  Globe,
  Network,
  Pause,
  Play,
  Schedule,
  Speed,
  Server,
  Terminal,
  Delete,
} from "@openstatus/icons";

import type { StatusVariant } from "@/components/common/status/dot";

export const monitorTypes = [
  {
    id: "http",
    label: "HTTP",
    icon: Globe,
  },
  {
    id: "tcp",
    label: "TCP",
    icon: Network,
  },
  {
    id: "dns",
    label: "DNS",
    icon: Server,
  },
  {
    id: "icmp",
    label: "ICMP",
    icon: Speed,
  },
  {
    id: "grpc",
    label: "gRPC",
    icon: Api,
  },
  {
    id: "heartbeat",
    label: "Heartbeat",
    icon: Schedule,
  },
] as const;

export const actions = [
  {
    id: "edit",
    label: "Settings",
    icon: Settings,
    variant: "default" as const,
  },
  {
    id: "copy-id",
    label: "Copy ID",
    icon: Copy,
    variant: "default" as const,
  },
  {
    id: "copy-curl",
    label: "Copy cURL",
    icon: Terminal,
    variant: "default" as const,
  },
  {
    id: "clone",
    label: "Clone",
    icon: Duplicate,
    variant: "default" as const,
  },
  // mutually exclusive: callers keep the one matching `monitor.active`
  {
    id: "pause",
    label: "Pause",
    icon: Pause,
    variant: "default" as const,
  },
  {
    id: "resume",
    label: "Resume",
    icon: Play,
    variant: "default" as const,
  },
  // {
  //   id: "export",
  //   label: "Export Code",
  //   icon: Code,
  //   variant: "default" as const,
  // },
  {
    id: "delete",
    label: "Delete",
    icon: Delete,
    variant: "destructive" as const,
  },
] as const;

export type MonitorAction = (typeof actions)[number];

export const getActions = (
  props: Partial<Record<MonitorAction["id"], () => Promise<void> | void>>,
): (MonitorAction & { onClick?: () => Promise<void> | void })[] => {
  return actions.map((action) => ({
    ...action,
    onClick: props[action.id as keyof typeof props],
  }));
};

type MonitorStatus = (typeof monitorStatus)[number];

export const monitorHealthConfig = {
  inactive: { label: "Inactive", variant: "default" },
  maintenance: { label: "Maintenance", variant: "info" },
  active: { label: "Normal", variant: "success" },
  degraded: { label: "Degraded", variant: "warning" },
  error: { label: "Failing", variant: "destructive" },
} as const satisfies Record<
  MonitorStatus | "inactive" | "maintenance",
  { label: string; variant: StatusVariant }
>;

export type MonitorHealth = keyof typeof monitorHealthConfig;

type MonitorHealthInput = {
  active: boolean | null;
  status: MonitorStatus;
  maintenance?: { until: Date } | null;
};

const monitorHealthOrder = [
  "error",
  "degraded",
  "maintenance",
  "active",
  "inactive",
] as const satisfies readonly MonitorHealth[];

/** Default order of every monitor list: what needs attention first, then by name. */
export function compareMonitorHealth(
  a: MonitorHealthInput & { name: string },
  b: MonitorHealthInput & { name: string },
): number {
  return (
    monitorHealthOrder.indexOf(getMonitorHealth(a)) -
      monitorHealthOrder.indexOf(getMonitorHealth(b)) ||
    a.name.localeCompare(b.name)
  );
}

/** Paused wins over maintenance; maintenance wins over the status it holds. */
export function getMonitorHealth(
  monitor: MonitorHealthInput,
  now = new Date(),
): MonitorHealth {
  if (!monitor.active) return "inactive";
  return monitor.maintenance && monitor.maintenance.until > now
    ? "maintenance"
    : monitor.status;
}

/** What a monitor picker needs of a monitor; the health fields add its status dot. */
export type MonitorOption = {
  id: number;
  name: string;
  url?: string;
  tags?: { name: string; color: string }[];
} & Partial<MonitorHealthInput>;

/** Monitors as `OptionList` items: status dot, name, tags, URL underneath. */
export function toMonitorOptions(monitors: MonitorOption[]) {
  return monitors.map((monitor) => ({
    id: monitor.id,
    label: monitor.name,
    description: monitor.url || undefined,
    tags: monitor.tags?.map(({ name, color }) => ({ name, color })),
    status:
      monitor.status === undefined || monitor.active === undefined
        ? undefined
        : monitorHealthConfig[
            getMonitorHealth({
              active: monitor.active,
              status: monitor.status,
              maintenance: monitor.maintenance,
            })
          ],
  }));
}
