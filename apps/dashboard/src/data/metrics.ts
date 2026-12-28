import type { RouterOutputs } from "@openstatus/api";
import { startOfDay, subDays } from "date-fns";

// The part of the metrics helpers a server route can call: `metrics.client.ts`
// is a client module and re-exports these.

export const PERIODS = ["1d", "7d", "14d", "30d", "90d"] as const;

// 14d+ require a paid plan; the dropdown gates them for free workspaces.
export const PAID_PERIODS = ["14d", "30d", "90d"] as const;

// longest window a free workspace may view; paid periods snap back to this.
export const FREE_MAX_PERIOD = "7d" as const;

export type Period = (typeof PERIODS)[number];

export type PaidPeriod = (typeof PAID_PERIODS)[number];

// widen to string[] so any Period can be tested, not just the paid literals
export function isPaidPeriod(period: string): period is PaidPeriod {
  return (PAID_PERIODS as readonly string[]).includes(period);
}

export const PERCENTILES = ["p50", "p75", "p90", "p95", "p99"] as const;

const PERCENTILE_MAP = {
  p50: "p50Latency",
  p75: "p75Latency",
  p90: "p90Latency",
  p95: "p95Latency",
  p99: "p99Latency",
} as const;

export function mapMetrics(metrics: RouterOutputs["tinybird"]["metrics"]) {
  return metrics.data?.map((metric) => {
    return {
      p50: metric.p50Latency,
      p75: metric.p75Latency,
      p90: metric.p90Latency,
      p95: metric.p95Latency,
      p99: metric.p99Latency,
      total: metric.count,
      uptime: (metric.success + metric.degraded) / metric.count,
      degraded: metric.degraded,
      error: metric.error,
      lastTimestamp: metric.lastTimestamp,
    };
  });
}

/** Only the current-window row carries a lastTimestamp; the previous-window row never does. */
export function hasMetricsData(metrics: RouterOutputs["tinybird"]["metrics"]) {
  return (mapMetrics(metrics) ?? []).some((row) => !!row.lastTimestamp);
}

export function mapUptime(status: RouterOutputs["tinybird"]["uptime"]) {
  return status.data
    .map((status) => {
      return {
        ...status,
        ok: status.success,
        interval: status.interval.getTime(),
        total: status.success + status.error + status.degraded,
      };
    })
    .reverse();
}

export function mapLatency(
  latency: RouterOutputs["tinybird"]["metricsLatency"],
  percentile: (typeof PERCENTILES)[number],
) {
  // pipes disagree on ORDER BY; the chart needs oldest → newest
  return [...(latency.data ?? [])]
    .sort(
      (a, b) =>
        new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime(),
    )
    .map((metric) => ({
      timestamp: metric.timestamp,
      latency: metric[PERCENTILE_MAP[percentile]],
    }));
}

export const periodToInterval = {
  "1d": 60,
  "7d": 240,
  "14d": 480,
  "30d": 1440,
  "90d": 1440,
} satisfies Record<(typeof PERIODS)[number], number>;

export const INTERVALS = [5, 15, 30, 60, 120, 240, 480, 1440] as const;
export type Interval = (typeof INTERVALS)[number];

// Minimum selectable resolution (minutes) per period. Long windows floor the
// interval so charts stay readable and queries bounded. Mirrors the server-side
// clamp in `@openstatus/api` tinybird router — keep the two in sync.
export const periodToMinInterval = {
  "1d": 5,
  "7d": 5,
  "14d": 5,
  "30d": 240,
  "90d": 1440,
} satisfies Record<(typeof PERIODS)[number], (typeof INTERVALS)[number]>;

// Coarsest useful resolution per period: a 1d window at 8h/1d buckets is 1–3 points.
export const periodToMaxInterval = {
  "1d": 240,
  "7d": 1440,
  "14d": 1440,
  "30d": 1440,
  "90d": 1440,
} satisfies Record<(typeof PERIODS)[number], (typeof INTERVALS)[number]>;

/** `interval` snapped into what `period` allows, as the Overview's control does. */
export function clampInterval(period: Period, interval: Interval) {
  return Math.min(
    Math.max(interval, periodToMinInterval[period]),
    periodToMaxInterval[period],
  ) as Interval;
}

const periodToDays = {
  "1d": 1,
  "7d": 7,
  "14d": 14,
  "30d": 30,
  "90d": 90,
} satisfies Record<(typeof PERIODS)[number], number>;

// computed per call so a tab left open past midnight keeps sliding its window;
// `now` carries the zone the day starts in, a `TZDate` away from the browser
export function periodToFromDate(
  period: (typeof PERIODS)[number],
  now = new Date(),
) {
  return startOfDay(subDays(now, periodToDays[period]));
}
