import { shareImage } from "@/app/api/share/_lib/image";
import {
  type ShareCell,
  ShareTable,
  monthLabel,
  percentCell,
  shareTableHeight,
} from "@/app/api/share/_lib/table";
import {
  HISTORY_SOURCES,
  type HistoryMonth,
  checkSuccess,
  checksTotal,
  historyMonths,
  historySourceLabel,
} from "@/data/monitor-history.client";
import { reportRange } from "@/data/monitor-report.client";
import { historyPeriodMonths } from "@/data/uptime-history.client";
import { formatDurationShort, formatNumber } from "@/lib/formatter";
import {
  historyShareSubtitle,
  historyShareUnavailable,
  parseHistoryShareOptions,
} from "@/lib/share/history";
import { parseShareId, pick, shareNotFound } from "@/lib/share/options";
import { getQueryClient, trpc } from "@/lib/trpc/server";

export const runtime = "nodejs";

const count = (value: number | undefined): ShareCell =>
  value === undefined
    ? { text: "—", tone: "muted" }
    : { text: formatNumber(value) };

export async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const monitorId = parseShareId((await params).id);
  return shareImage(req, async ({ query }) => {
    if (monitorId === null) return shareNotFound();
    const { months, threshold } = parseHistoryShareOptions(query);
    // what the months are measured by, like the tab's own switch
    const source = pick(HISTORY_SOURCES, query.get("source"), "outages");
    const client = getQueryClient();

    const [monitor, workspace] = await Promise.all([
      client.fetchQuery(trpc.monitor.get.queryOptions({ id: monitorId })),
      client.fetchQuery(trpc.workspace.get.queryOptions()),
    ]);
    const limit = workspace.limits["uptime-history"];
    if (limit === 0) return historyShareUnavailable();
    const [report, history] = await Promise.all([
      client.fetchQuery(
        trpc.monitorIncident.report.queryOptions({
          monitorId,
          ...reportRange(new Date(), historyPeriodMonths(months, limit)),
        }),
      ),
      client.fetchQuery(
        trpc.monitor.getUptimeHistory.queryOptions({ id: monitorId }),
      ),
    ]);
    const from = report.months[0]?.month.slice(0, 10) ?? "";
    const runs = (history.runs ?? []).filter((c) => c.day >= from);
    if (source === "runs" && runs.length === 0) {
      return new Response("This monitor has no runs to show.", { status: 400 });
    }
    const rows = historyMonths(
      report.months,
      report.incidents,
      history.days.filter((c) => c.day >= from),
      runs,
    );
    const table =
      source === "outages"
        ? {
            lead: "Availability from outages",
            head: ["Availability", "Downtime", "Outages"],
            cells: (month: HistoryMonth) => [
              percentCell(month.availability, threshold),
              {
                text: month.downtimeMs
                  ? formatDurationShort(month.downtimeMs)
                  : "—",
              },
              // every outage, excused ones too, like the tab's own count
              count(month.incidents.length),
            ],
          }
        : {
            lead: `Check success from ${source}`,
            head: ["Success", historySourceLabel[source], "Degraded", "Failed"],
            cells: (month: HistoryMonth) => {
              const checks = month[source];
              return [
                percentCell(checkSuccess(checks), threshold),
                count(checks ? checksTotal(checks) : undefined),
                count(checks?.degraded),
                count(checks?.error),
              ];
            },
          };

    return {
      title: monitor.name,
      subtitle: historyShareSubtitle({
        lead: table.lead,
        // a young monitor has fewer months than the period
        months: rows.length,
        threshold,
        timeZone: "UTC",
      }),
      plotHeight: shareTableHeight(rows.length),
      plot: ({ width, height, colors }) => (
        <ShareTable
          width={width}
          height={height}
          labelWidth={260}
          corner="Month"
          head={table.head}
          rows={rows.map((month) => ({
            label: monthLabel(month.key, "long"),
            cells: table.cells(month),
          }))}
          hidden={["earlier month", "earlier months"]}
          colors={colors}
        />
      ),
    };
  });
}
