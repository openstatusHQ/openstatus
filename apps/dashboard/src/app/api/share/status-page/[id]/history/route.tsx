import { sharePlotWidth } from "@/app/api/share/_lib/card";
import { shareImage } from "@/app/api/share/_lib/image";
import {
  ShareTable,
  monthLabel,
  percentCell,
  shareCount,
  shareTableHeight,
} from "@/app/api/share/_lib/table";
import {
  historyMetric,
  historyRows,
  pageMonthUptime,
} from "@/data/status-page-history";
import { UPTIME_MODE_VALUES } from "@/data/uptime-calculation.client";
import {
  historyShareSubtitle,
  historyShareUnavailable,
  parseHistoryShareOptions,
} from "@/lib/share/history";
import { parseShareId, shareNotFound } from "@/lib/share/options";
import { getQueryClient, trpc } from "@/lib/trpc/server";

export const runtime = "nodejs";

const LABEL = 300;
// narrower than this and a month's figure runs into its neighbour
const MIN_COLUMN = 125;

export async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const id = parseShareId((await params).id);
  return shareImage(req, async ({ query, size }) => {
    if (id === null) return shareNotFound();
    const { months, threshold } = parseHistoryShareOptions(query);
    // a calculation being previewed on the tab; absent, the page's own
    const calculation = UPTIME_MODE_VALUES.find(
      (v) => v === query.get("calculation"),
    );
    const client = getQueryClient();

    const [page, workspace] = await Promise.all([
      client.fetchQuery(trpc.page.get.queryOptions({ id })),
      client.fetchQuery(trpc.workspace.get.queryOptions()),
    ]);
    if (workspace.limits["uptime-history"] === 0) {
      return historyShareUnavailable();
    }
    const history = await client.fetchQuery(
      trpc.page.getUptimeHistory.queryOptions({
        id,
        mode: calculation,
        months: months ?? undefined,
      }),
    );
    const rows = historyRows(history.rows, historyMetric(null, history.mode));
    // the newest months that fit the image's width; the rest is counted
    // under the table
    const keys = history.months
      .toSorted()
      .toReversed()
      .slice(0, Math.floor((sharePlotWidth(size) - LABEL) / MIN_COLUMN));
    const earlier = history.months.length - keys.length;

    return {
      title: page.title,
      subtitle: historyShareSubtitle({
        lead: "Uptime",
        months: keys.length,
        threshold,
        timeZone: history.timeZone,
      }),
      // the summary row, every component, and the line that counts earlier months
      plotHeight: shareTableHeight(1 + rows.length + (earlier > 0 ? 1 : 0)),
      plot: ({ width, height, colors }) => (
        <ShareTable
          width={width}
          height={height}
          labelWidth={LABEL}
          corner="Component"
          head={keys.map((key) => monthLabel(key, "short"))}
          rows={[
            {
              label: "All components",
              strong: true,
              cells: keys.map((key) =>
                percentCell(pageMonthUptime(rows, key), threshold),
              ),
            },
            ...rows.map((row) => ({
              label: row.component.name,
              cells: keys.map((key) =>
                percentCell(row.months[key]?.percentage ?? null, threshold),
              ),
            })),
          ]}
          hidden={["more component", "more components"]}
          more={
            earlier > 0
              ? shareCount(earlier, ["earlier month", "earlier months"])
              : undefined
          }
          colors={colors}
        />
      ),
    };
  });
}
