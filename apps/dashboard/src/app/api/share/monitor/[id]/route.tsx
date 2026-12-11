import { endOfDay } from "date-fns";

import { type ShareCardContent, ShareEmpty } from "@/app/api/share/_lib/card";
import { Lines, StatusBars } from "@/app/api/share/_lib/chart";
import { shareImage } from "@/app/api/share/_lib/image";
import { PERCENTILE_COLORS } from "@/app/api/share/_lib/theme";
import {
  FREE_MAX_PERIOD,
  PERIODS,
  type Period,
  isPaidPeriod,
  mapLatency,
  mapMetrics,
  mapUptime,
  periodToFromDate,
  periodToInterval,
} from "@/data/metrics";
import {
  formatMilliseconds,
  formatNumber,
  truncatePercentage,
} from "@/lib/formatter";
import { pick } from "@/lib/share/options";
import { getQueryClient, trpc } from "@/lib/trpc/server";

export const runtime = "nodejs";

const CARDS = ["uptime", "latency"] as const;
const SHARE_PERCENTILES = ["p50", "p90", "p95", "p99"] as const;

const PERIOD_LABEL = {
  "1d": "Last day",
  "7d": "Last 7 days",
  "14d": "Last 14 days",
  "30d": "Last 30 days",
  "90d": "Last 90 days",
} satisfies Record<Period, string>;

export async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  return shareImage(req, async ({ query, timeZone }) => {
    const card = pick(CARDS, query.get("card"), "uptime");
    const requested = pick(PERIODS, query.get("period"), "1d");
    const client = getQueryClient();
    const [monitor, workspace] = await Promise.all([
      client.fetchQuery(
        trpc.monitor.get.queryOptions({ id: Number.parseInt(id) }),
      ),
      client.fetchQuery(trpc.workspace.get.queryOptions()),
    ]);
    if (monitor.jobType === "heartbeat") {
      return new Response("Heartbeat monitors have no checks to chart.", {
        status: 400,
      });
    }
    const type = monitor.jobType as "http" | "tcp" | "dns" | "icmp" | "grpc";
    // the same snap-back the Overview applies to a free workspace
    const period =
      workspace.plan === "free" && isPaidPeriod(requested)
        ? FREE_MAX_PERIOD
        : requested;
    const interval = periodToInterval[period];
    const fromDate = periodToFromDate(period).toISOString();
    const toDate = endOfDay(new Date()).toISOString();
    const day = (date: Date) =>
      date.toLocaleDateString("en-US", {
        timeZone,
        month: "short",
        day: "numeric",
      });
    // a tick per bucket for a day of hours or a run of days; in between, one per
    // day, on the first bucket of that day in the viewer's time zone
    const ticks = (dates: Date[]) =>
      dates.map((date, i) => {
        if (interval >= 1440) return day(date);
        if (period === "1d") {
          return date.toLocaleTimeString("en-US", {
            timeZone,
            hour: "numeric",
          });
        }
        return i > 0 && day(date) !== day(dates[i - 1]) ? day(date) : "";
      });

    const metrics = await client.fetchQuery(
      trpc.tinybird.metrics.queryOptions({ monitorId: id, period, type }),
    );
    // only the current-window row carries a lastTimestamp
    const current = mapMetrics(metrics)?.find((row) => !!row.lastTimestamp);

    const title = monitor.name;

    if (card === "uptime") {
      const uptime = mapUptime(
        await client.fetchQuery(
          trpc.tinybird.uptime.queryOptions({
            monitorId: id,
            fromDate,
            toDate,
            interval,
            type,
            // 30d MV only retains 30 days; the 90d window needs the 90d uptime pipe
            period: period === "90d" ? "90d" : "30d",
          }),
        ),
      );
      return {
        title,
        subtitle: `Uptime · ${PERIOD_LABEL[period]}`,
        figures: [
          {
            label: "Uptime",
            // truncated: one failed check in a hundred thousand must not read as 100%
            value: current
              ? `${truncatePercentage(current.uptime * 100, 3)}%`
              : "—",
          },
          { label: "Checks", value: formatNumber(current?.total ?? 0) },
          {
            label: "Degraded",
            value: formatNumber(current?.degraded ?? 0),
            tone: current?.degraded ? "warning" : undefined,
          },
          {
            label: "Failing",
            value: formatNumber(current?.error ?? 0),
            tone: current?.error ? "destructive" : undefined,
          },
        ],
        plot: ({ width, height, colors }) =>
          uptime.some((bucket) => bucket.total > 0) ? (
            <StatusBars
              width={width}
              height={height}
              bars={uptime}
              labels={ticks(uptime.map((bucket) => new Date(bucket.interval)))}
              colors={colors}
            />
          ) : (
            <ShareEmpty colors={colors}>No checks in this period</ShareEmpty>
          ),
      } satisfies ShareCardContent;
    }
    const response = await client.fetchQuery(
      trpc.tinybird.metricsLatency.queryOptions({
        monitorId: id,
        period,
        type,
        interval,
        fromDate,
        toDate,
      }),
    );
    // back to front, so the median is drawn over the tail
    const series = SHARE_PERCENTILES.toReversed().map((key) => ({
      key,
      color: PERCENTILE_COLORS[key],
      values: mapLatency(response, key).map((point) => point.latency ?? 0),
    }));
    const dates = mapLatency(response, "p50").map(
      (point) => new Date(point.timestamp),
    );
    return {
      title,
      subtitle: `Latency · ${PERIOD_LABEL[period]}`,
      figures: SHARE_PERCENTILES.map((key) => ({
        label: key.toUpperCase(),
        value: current ? formatMilliseconds(current[key] ?? 0) : "—",
        dot: PERCENTILE_COLORS[key],
      })),
      plot: ({ width, height, colors }) =>
        dates.length > 0 ? (
          <Lines
            width={width}
            height={height}
            series={series}
            labels={ticks(dates)}
            // seconds once the axis passes one, so the labels stay short
            format={(tick, max) =>
              max >= 1000 ? `${tick / 1000}s` : `${tick}ms`
            }
            reference={
              monitor.degradedAfter
                ? { value: monitor.degradedAfter, label: "Degraded" }
                : undefined
            }
            colors={colors}
          />
        ) : (
          <ShareEmpty colors={colors}>No latency in this period</ShareEmpty>
        ),
    } satisfies ShareCardContent;
  });
}
