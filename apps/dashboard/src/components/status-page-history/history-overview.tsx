"use client";

import { Calendar } from "@openstatus/icons";
import {
  StatusCalendar,
  type StatusCalendarMarker,
} from "@openstatus/ui/components/blocks/status-calendar";
import { Stack } from "@openstatus/ui/components/custom/stack";
import { Text } from "@openstatus/ui/components/custom/text";
import { Badge } from "@openstatus/ui/components/ui/badge";
import { eachDayOfInterval, format, startOfDay } from "date-fns";
import { useMemo } from "react";

import {
  MetricStrip,
  MetricStripAside,
  MetricStripItem,
  MetricStripLabel,
  MetricStripRow,
  MetricStripValue,
} from "@/components/content/chart/metric-strip";
import {
  Activity,
  ActivityHeader,
  ActivityPeriod,
  ActivityTitle,
} from "@/components/content/detail/activity";
import { ComponentListName } from "@/components/content/detail/component-list";
import {
  EventGroup,
  EventGroupCount,
  EventGroupEmpty,
  EventGroupHeader,
  EventGroupHint,
  EventGroupTitle,
} from "@/components/content/detail/event-group";
import {
  EventList,
  EventListMore,
  EventRow,
} from "@/components/content/detail/event-list";
import {
  HistoryBars,
  HistoryDot,
  HistoryFigure,
  MonthStripBar,
  MonthStripButton,
  MonthStripDots,
  MonthStripRow,
  MonthStripValue,
  MonthStripYear,
} from "@/components/content/history/history";
import {
  EmptyStateDescription,
  EmptyStateMedia,
  EmptyStateTitle,
} from "@/components/content/layout/empty-state";
import { formatSlaTarget } from "@/data/sla-policies.client";
import {
  type HistoryEvent,
  type HistoryItem,
  type HistoryRow,
  type HistorySla,
  downtimeMinutes,
  eventsForMonth,
  historyItemKey,
  historyItemKind,
  historyItems,
  monthKeyToDate,
  monthKeyToFullLabel,
  pageMonthUptime,
} from "@/data/status-page-history";
import type { UptimeMode } from "@/data/uptime-calculation.client";
import { usePaged } from "@/hooks/use-paged";
import {
  formatDurationShort,
  formatNumber,
  inTimeZone,
  truncatePercentage,
} from "@/lib/formatter";

import { HistoryItemLegend, HistoryItemRow } from "./history-item-row";

const pct = (v: number | null | undefined) =>
  v === null || v === undefined ? "–" : `${truncatePercentage(v)}%`;

// counted checks only translate to time as an estimate of the month
const formatDowntime = (minutes: number | null, estimate = false) =>
  minutes === null
    ? "–"
    : `${estimate && minutes > 0 ? "~" : ""}${formatDurationShort(minutes * 60_000)}`;

// a resolved report carries "success", but history shows what happened, not the end state
const markerStatus = (event: HistoryEvent): StatusCalendarMarker["status"] =>
  event.type === "report" && event.status !== "error"
    ? "degraded"
    : event.status;

function toMarkers(
  items: HistoryItem[],
  timeZone: string,
): StatusCalendarMarker[] {
  // the calendar buckets by local day, so hand it the zone's calendar day
  const zoneDay = (date: Date) => startOfDay(inTimeZone(date, timeZone));
  return items.flatMap((item) => {
    const days = eachDayOfInterval({
      start: zoneDay(item.from),
      end: zoneDay(item.to ?? new Date()),
    });
    const where = item.components.join(", ");
    return days.map((date) =>
      item.kind === "excused"
        ? {
            id: `${historyItemKey(item)}-${date.getTime()}`,
            date,
            status: "empty" as const,
            type: "incident" as const,
            name: `Excused · ${where}`,
            from: item.from,
            to: item.to,
            hatched: true,
          }
        : item.kind === "window"
          ? {
              id: `${historyItemKey(item)}-${date.getTime()}`,
              date,
              status: "info" as const,
              type: "maintenance" as const,
              hatched: true,
              name: `Window · ${item.window.title} · ${where}`,
              from: item.from,
              to: item.to,
            }
          : {
              id: `${historyItemKey(item)}-${date.getTime()}`,
              date,
              status: markerStatus(item.event),
              type: item.event.type,
              name: `${item.event.name} · ${where}`,
              from: item.from,
              to: item.to,
            },
    );
  });
}

// keyed by month so paging restarts when the month changes
function MonthEventList({
  items,
  mode,
  timeZone,
}: {
  items: HistoryItem[];
  mode: UptimeMode;
  timeZone: string;
}) {
  const paged = usePaged(items);
  return (
    <EventList>
      {paged.visible.map((item) => (
        <HistoryItemRow
          key={historyItemKey(item)}
          item={item}
          mode={mode}
          timeZone={timeZone}
        />
      ))}
      {paged.hasMore ? (
        <EventListMore onClick={paged.showMore}>Show older</EventListMore>
      ) : null}
    </EventList>
  );
}

export function HistoryOverview({
  rows,
  months,
  month,
  onMonthChange,
  timeZone,
  uptime,
  mode,
  isPreview,
  sla,
}: {
  /** with a policy the page figure is Combined and judged against its target */
  sla?: HistorySla | null;
  rows: HistoryRow[];
  /** oldest first, the last one in progress */
  months: string[];
  /** YYYY-MM to show; null or outside `months`, the latest */
  month: string | null;
  onMonthChange: (month: string | null) => void;
  timeZone: string;
  uptime: number | null;
  mode: UptimeMode;
  isPreview: boolean;
}) {
  const desc = useMemo(() => months.toReversed(), [months]);
  const selected = month && months.includes(month) ? month : desc[0];
  // the month in progress drops out of the URL
  const setSelected = (key: string) =>
    onMonthChange(key === desc[0] ? null : key);
  const items = useMemo(() => historyItems(rows), [rows]);
  const markers = useMemo(() => toMarkers(items, timeZone), [items, timeZone]);
  const pageDowns = desc.map((key) => {
    if (!sla) return downtimeMinutes(pageMonthUptime(rows, key), key, timeZone);
    const value = sla.months[key];
    return value ? value.downtimeMs / 60_000 : null;
  });
  const slaTotals = Object.values(sla?.months ?? {}).reduce(
    (acc, m) => ({
      down: acc.down + (m?.downtimeMs ?? 0),
      total: acc.total + (m?.totalMs ?? 0),
    }),
    { down: 0, total: 0 },
  );
  const pageUptime = !sla
    ? uptime
    : slaTotals.total > 0
      ? ((slaTotals.total - slaTotals.down) / slaTotals.total) * 100
      : null;
  const selectedSla = sla?.months[selected] ?? null;
  const underTarget =
    !!sla && pageUptime !== null && pageUptime < sla.policy.target / 1000;
  const budgetLeftMs = sla?.budgetLeftMs ?? null;
  const maxDown = Math.max(1, ...pageDowns.map((d) => d ?? 0));
  const index = desc.indexOf(selected);
  const monthItems = eventsForMonth(items, selected, timeZone);
  const count = (kind: HistoryItem["kind"]) =>
    items.filter((item) => item.kind === kind).length;
  const totalDown = pageDowns.reduce<number>((a, d) => a + (d ?? 0), 0);
  // Combined is measured time, never an estimate from check counts
  const estimate = !sla && rows.some((row) => row.unit !== "time");

  return (
    <>
      <MetricStrip>
        <MetricStripRow>
          <MetricStripItem>
            <MetricStripLabel>{sla ? "Combined" : "Uptime"}</MetricStripLabel>
            <MetricStripValue>
              {underTarget ? (
                <Text tone="destructive">{pct(pageUptime)}</Text>
              ) : (
                pct(pageUptime)
              )}
              {/* narrow strips truncate the label instead; the sentence above says it too */}
              <MetricStripAside wide below>
                {sla ? (
                  `target ${formatSlaTarget(sla.policy.target)}`
                ) : (
                  <Badge variant={isPreview ? "secondary" : "outline"}>
                    {isPreview ? "Preview" : "Public"}
                  </Badge>
                )}
              </MetricStripAside>
            </MetricStripValue>
          </MetricStripItem>
          {budgetLeftMs !== null ? (
            <MetricStripItem>
              <MetricStripLabel>Budget this month</MetricStripLabel>
              <MetricStripValue>
                {budgetLeftMs < 0 ? (
                  <Text tone="destructive">
                    {formatDurationShort(-budgetLeftMs)}
                  </Text>
                ) : (
                  formatDurationShort(budgetLeftMs)
                )}
                <MetricStripAside wide below>
                  {budgetLeftMs >= 0 ? "left" : "over budget"}
                </MetricStripAside>
              </MetricStripValue>
            </MetricStripItem>
          ) : null}
          {[
            ["Downtime", formatDowntime(totalDown, estimate)],
            ["Events", String(count("event"))],
            ["Excused", String(count("excused"))],
            ["Windows", String(count("window"))],
            ["Components", String(rows.length)],
          ].map(([label, value]) => (
            <MetricStripItem key={label}>
              <MetricStripLabel>{label}</MetricStripLabel>
              <MetricStripValue>{value}</MetricStripValue>
            </MetricStripItem>
          ))}
        </MetricStripRow>
      </MetricStrip>

      <Activity>
        <ActivityHeader>
          <ActivityTitle>Downtime by month</ActivityTitle>
          <ActivityPeriod>Pick a month for its events</ActivityPeriod>
        </ActivityHeader>
        <MetricStrip>
          <MonthStripRow count={desc.length}>
            {desc.map((key, i) => {
              const down = pageDowns[i];
              const year = key.slice(0, 4);
              // only where the strip crosses into an older year
              const showYear = i > 0 && desc[i - 1].slice(0, 4) !== year;
              const dots = eventsForMonth(items, key, timeZone).toSorted(
                (a, b) => a.from.getTime() - b.from.getTime(),
              );
              return (
                <MonthStripButton
                  key={key}
                  aria-pressed={key === selected}
                  aria-label={`${monthKeyToFullLabel(key)}: ${formatDowntime(down, estimate)} downtime, ${dots.length} events${sla?.months[key]?.met === false ? ", target missed" : ""}`}
                  onClick={() => setSelected(key)}
                >
                  <MetricStripLabel>
                    {format(monthKeyToDate(key), "MMM")}
                    {showYear ? <MonthStripYear>{year}</MonthStripYear> : null}
                  </MetricStripLabel>
                  <MonthStripBar
                    ratio={down !== null ? down / maxDown : null}
                    selected={key === selected}
                  />
                  <MonthStripValue>
                    {sla?.months[key]?.met === false ? (
                      <Text tone="destructive">
                        {formatDowntime(down, estimate)}
                      </Text>
                    ) : (
                      formatDowntime(down, estimate)
                    )}
                    {dots.length > 0 ? (
                      <MonthStripDots inline>
                        {dots.map((item) => (
                          <HistoryDot
                            key={historyItemKey(item)}
                            kind={historyItemKind(item)}
                            size="sm"
                          />
                        ))}
                      </MonthStripDots>
                    ) : null}
                  </MonthStripValue>
                </MonthStripButton>
              );
            })}
          </MonthStripRow>
        </MetricStrip>
      </Activity>

      <Activity>
        <ActivityHeader>
          <ActivityTitle>Activity</ActivityTitle>
        </ActivityHeader>
        <StatusCalendar
          markers={markers}
          month={monthKeyToDate(selected)}
          onMonthChange={(m) => {
            const key = format(m, "yyyy-MM");
            if (months.includes(key)) setSelected(key);
          }}
          disableFuture
          title="All components"
        />
        <HistoryItemLegend />
      </Activity>

      <EventGroup>
        <EventGroupHeader>
          <EventGroupTitle>
            {monthKeyToFullLabel(selected)}
            <EventGroupCount>{monthItems.length}</EventGroupCount>
          </EventGroupTitle>
          <EventGroupHint>
            {pct(
              sla ? selectedSla?.percentage : pageMonthUptime(rows, selected),
            )}{" "}
            · {formatDowntime(pageDowns[index], estimate)} down
            {sla && selectedSla
              ? ` · target ${formatSlaTarget(sla.policy.target)} ${selectedSla.met ? "met" : "missed"}`
              : ""}
            {index === 0 ? " · in progress" : ""}
          </EventGroupHint>
        </EventGroupHeader>
        <MonthEventList
          key={selected}
          items={monthItems}
          mode={mode}
          timeZone={timeZone}
        />
        <EventGroupEmpty>
          <EmptyStateMedia>
            <Calendar />
          </EmptyStateMedia>
          <EmptyStateTitle>Quiet month</EmptyStateTitle>
          <EmptyStateDescription>
            No outages, status reports, maintenances or windows.
          </EmptyStateDescription>
        </EventGroupEmpty>
      </EventGroup>

      <EventGroup>
        <EventGroupHeader>
          <EventGroupTitle>
            Components
            <EventGroupCount>{rows.length}</EventGroupCount>
          </EventGroupTitle>
          <EventGroupHint>
            Downtime per month, last {months.length} months
          </EventGroupHint>
        </EventGroupHeader>
        <EventList>
          {rows.map((row) => {
            const value = row.months[selected]?.percentage ?? null;
            const counts = row.months[selected];
            const downs = desc.map((key) =>
              downtimeMinutes(row.months[key]?.percentage, key, timeZone),
            );
            return (
              <EventRow key={row.component.id} layout="line">
                <ComponentListName>{row.component.name}</ComponentListName>
                <Stack
                  as="span"
                  direction="row"
                  align="center"
                  gap="3"
                  shrink={false}
                  push
                >
                  {counts && row.unit !== "time" ? (
                    <HistoryFigure tone="muted" show="wide">
                      {formatNumber(counts.error)} of{" "}
                      {formatNumber(counts.ok + counts.degraded + counts.error)}{" "}
                      {row.unit} failed
                    </HistoryFigure>
                  ) : null}
                  <HistoryBars values={downs} selected={index} />
                  <HistoryFigure
                    column
                    tone={value === null ? "faint" : "foreground"}
                  >
                    {value === null
                      ? "no data"
                      : formatDowntime(downs[index], row.unit !== "time")}
                  </HistoryFigure>
                  <HistoryFigure column tone="muted" show="sm">
                    {pct(value)}
                  </HistoryFigure>
                </Stack>
              </EventRow>
            );
          })}
        </EventList>
        <EventGroupEmpty>
          <EmptyStateMedia>
            <Calendar />
          </EmptyStateMedia>
          <EmptyStateTitle>No components</EmptyStateTitle>
          <EmptyStateDescription>
            Add components to the page to track their uptime.
          </EmptyStateDescription>
        </EventGroupEmpty>
      </EventGroup>
    </>
  );
}
