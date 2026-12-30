"use client";

import type { RouterOutputs } from "@openstatus/api";

import {
  type MetricStatus,
  MetricStrip,
  MetricStripItem,
  MetricStripLabel,
  MetricStripRow,
  MetricStripSkeleton,
  MetricStripTime,
  MetricStripValue,
} from "@/components/content/chart/metric-strip";
import {
  type PingDay,
  formatNextPing,
  getHeartbeatHealth,
  heartbeatExpectedAt,
  heartbeatHealthConfig,
} from "@/data/heartbeat.client";
import { useHydrated } from "@/hooks/use-hydrated";
import { useNow } from "@/hooks/use-now";
import {
  formatDistanceToNowShort,
  formatDurationShort,
  formatNumber,
} from "@/lib/formatter";

type Monitor = NonNullable<RouterOutputs["monitor"]["get"]>;
type Heartbeat = NonNullable<RouterOutputs["monitor"]["heartbeat"]>;

const TICK_MS = 10_000;

// owns the clock, so the tick re-renders these cards and not the page
export function HeartbeatSection({
  monitor,
  heartbeat: state,
  isLoading,
  days,
  downtime,
  isWindowLoading,
}: {
  monitor: Monitor;
  heartbeat: Heartbeat | null | undefined;
  isLoading: boolean;
  days: PingDay[] | undefined;
  /** ms down in the window; undefined until the incidents load */
  downtime: number | undefined;
  isWindowLoading: boolean;
}) {
  const now = useNow(TICK_MS);
  // the server has no clock to share: relative times and "late" wait for hydration
  const hydrated = useHydrated();
  const health = state
    ? getHeartbeatHealth(monitor, state, hydrated ? now : new Date(0))
    : undefined;
  const heartbeat = hydrated ? state : undefined;
  const expectedAt =
    heartbeat && health !== "paused" ? heartbeatExpectedAt(heartbeat) : null;
  const failed = days?.reduce((sum, day) => sum + day.error, 0);

  const healthStatus = health
    ? heartbeatHealthConfig[health].status
    : undefined;

  const metrics: {
    label: string;
    status?: MetricStatus;
    active?: boolean;
    /** undefined while it loads, or for good when its query failed */
    value: React.ReactNode | undefined;
    isLoading: boolean;
  }[] = [
    {
      label: "Status",
      status: healthStatus,
      active:
        healthStatus === "destructive" || healthStatus === "warning"
          ? true
          : undefined,
      value: health ? heartbeatHealthConfig[health].label : undefined,
      isLoading,
    },
    {
      label: "Last ping",
      value: !heartbeat ? undefined : heartbeat.lastPingAt ? (
        <MetricStripTime date={heartbeat.lastPingAt}>
          {formatDistanceToNowShort(heartbeat.lastPingAt)}
        </MetricStripTime>
      ) : (
        "—"
      ),
      isLoading: isLoading || !hydrated,
    },
    {
      label: "Next ping",
      value: !heartbeat ? undefined : expectedAt ? (
        <MetricStripTime date={expectedAt}>
          {formatNextPing(expectedAt, now)}
        </MetricStripTime>
      ) : (
        "—"
      ),
      isLoading: isLoading || !hydrated,
    },
    {
      label: "Failed",
      status: "destructive",
      active: failed === undefined ? undefined : failed > 0,
      value: failed === undefined ? undefined : formatNumber(failed),
      isLoading: isWindowLoading,
    },
    {
      label: "Downtime",
      value:
        downtime === undefined
          ? undefined
          : downtime > 0
            ? formatDurationShort(downtime)
            : "None",
      isLoading: isWindowLoading,
    },
  ];

  return (
    <MetricStrip>
      <MetricStripRow>
        {metrics.map((metric) => (
          <MetricStripItem
            key={metric.label}
            status={metric.status}
            active={metric.active}
          >
            <MetricStripLabel>{metric.label}</MetricStripLabel>
            {metric.value !== undefined ? (
              <MetricStripValue>{metric.value}</MetricStripValue>
            ) : metric.isLoading ? (
              <MetricStripSkeleton />
            ) : (
              <MetricStripValue>—</MetricStripValue>
            )}
          </MetricStripItem>
        ))}
      </MetricStripRow>
    </MetricStrip>
  );
}
