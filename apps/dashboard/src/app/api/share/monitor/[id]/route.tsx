import { TZDate } from "@date-fns/tz";
import { endOfDay } from "date-fns";

import { type ShareCardContent, ShareEmpty } from "@/app/api/share/_lib/card";
import { Lines, StatusBars } from "@/app/api/share/_lib/chart";
import { shareImage } from "@/app/api/share/_lib/image";
import { PERCENTILE_COLORS } from "@/app/api/share/_lib/theme";
import {
  FREE_MAX_PERIOD,
  INTERVALS,
  clampInterval,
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
import {
  parseShareId,
  pick,
  pickNumber,
  shareNotFound,
} from "@/lib/share/options";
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
  const monitorId = parseShareId((await params).id);
  return shareImage(req, async ({ query, timeZone }) => {
    if (monitorId === null) return shareNotFound();
    const id = String(monitorId);
    const card = pick(CARDS, query.get("card"), "uptime");
    const requested = pick(PERIODS, query.get("period"), "1d");
    const client = getQueryClient();
    const [monitor, workspace] = await Promise.all([
      client.fetchQuery(trpc.monitor.get.queryOptions({ id: monitorId })),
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
    // the window the Overview asks for: whole days in the viewer's zone, not
    // the server's
    const now = TZDate.tz(timeZone);
    const fromDate = new Date(+periodToFromDate(period, now)).toISOString();
    const toDate = new Date(+endOfDay(now)).toISOString();
    // the Overview's region filter, passed on as the page passes it; a free
    // workspace has none, and the procedures drop it there too
    const picked = (query.get("regions") ?? "").split(",").filter(Boolean);
    const regions =
      workspace.plan !== "free" && picked.length > 0 ? picked : undefined;
    const configured = [
      ...monitor.regions,
      ...(monitor.privateLocations ?? []).map((location) => `${location.id}`),
    ];
    // named in the subtitle only when it narrows the monitor's own regions
    const kept = configured.filter((region) => regions?.includes(region));
    const scope = [
      PERIOD_LABEL[period],
      ...(regions && kept.length < configured.length
        ? [`${kept.length} of ${configured.length} regions`]
        : []),
    ].join(" · ");
    const day = (date: Date) =>
      date.toLocaleDateString("en-US", {
        timeZone,
        month: "short",
        day: "numeric",
      });
    // a tick per bucket for a day of hours or a run of days; in between, one per
    // day, on the first bucket of that day in the viewer's time zone
    const hour = (date: Date) =>
      date.toLocaleTimeString("en-US", {
        timeZone,
        hour: "2-digit",
        hourCycle: "h23",
      });
    const clock = (date: Date) =>
      date.toLocaleTimeString("en-US", {
        timeZone,
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
      });
    const ticks = (dates: Date[], interval: number) =>
      dates.map((date, i) => {
        if (interval >= 1440) return day(date);
        if (period === "1d") {
          // finer than an hour: only the first bucket of each hour is named
          return interval >= 60 || i === 0 || hour(date) !== hour(dates[i - 1])
            ? clock(date)
            : "";
        }
        return i > 0 && day(date) !== day(dates[i - 1]) ? day(date) : "";
      });

    const metrics = await client.fetchQuery(
      trpc.tinybird.metrics.queryOptions({
        monitorId: id,
        period,
        type,
        regions,
      }),
    );
    // only the current-window row carries a lastTimestamp
    const current = mapMetrics(metrics)?.find((row) => !!row.lastTimestamp);

    const title = monitor.name;

    if (card === "uptime") {
      const uptime = mapUptime(
        await client.fetchQuery(
          trpc.tinybird.uptime.queryOptions({
            monitorId: id,
            regions,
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
        subtitle: `Uptime · ${scope}`,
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
              labels={ticks(
                uptime.map((bucket) => new Date(bucket.interval)),
                interval,
              )}
              colors={colors}
            />
          ) : (
            <ShareEmpty colors={colors}>No checks in this period</ShareEmpty>
          ),
      } satisfies ShareCardContent;
    }
    // the Overview's resolution control, snapped into the period's bounds like
    // the page does; without one, the image's own default
    const asked = pickNumber(INTERVALS, query.get("interval"));
    const resolution = asked === null ? interval : clampInterval(period, asked);
    const response = await client.fetchQuery(
      trpc.tinybird.metricsLatency.queryOptions({
        monitorId: id,
        regions,
        period,
        type,
        interval: resolution,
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
      subtitle: `Latency · ${scope}`,
      figures: SHARE_PERCENTILES.map((key) => ({
        label: key.toUpperCase(),
        // no samples is not zero latency
        value:
          current && current[key] !== null && current[key] !== undefined
            ? formatMilliseconds(current[key])
            : "—",
        dot: PERCENTILE_COLORS[key],
      })),
      plot: ({ width, height, colors }) =>
        dates.length > 0 ? (
          <Lines
            width={width}
            height={height}
            series={series}
            labels={ticks(dates, resolution)}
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
