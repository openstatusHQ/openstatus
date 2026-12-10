"use client";

import { Calendar } from "@openstatus/icons";
import {
  StatusCalendar,
  type StatusCalendarMarker,
} from "@openstatus/ui/components/blocks/status-calendar";
import { Text } from "@openstatus/ui/components/custom/text";
import { Badge } from "@openstatus/ui/components/ui/badge";
import { TableBody, TableHeader } from "@openstatus/ui/components/ui/table";
import {
  getCoreRowModel,
  getPaginationRowModel,
  useReactTable,
} from "@tanstack/react-table";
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
} from "@/components/content/detail/event-list";
import { MonthStripYear } from "@/components/content/history/history";
import {
  MonthTable,
  MonthTableCell,
  MonthTableHead,
  MonthTableMonth,
  MonthTableRow,
} from "@/components/content/history/month-table";
import {
  EmptyStateDescription,
  EmptyStateMedia,
  EmptyStateTitle,
} from "@/components/content/layout/empty-state";
import { columns } from "@/components/data-table/uptime-history/columns";
import { DataTablePaginationSimple } from "@/components/ui/data-table/data-table-pagination";
import { formatSlaTarget, meetsSlaTarget } from "@/data/policies.client";
import {
  type HistoryEvent,
  type HistoryItem,
  type HistoryRow,
  type HistorySla,
  downtimeMinutes,
  eventsForMonth,
  historyItemKey,
  historyItems,
  monthKeyToDate,
  monthKeyToFullLabel,
  pageMonthUptime,
} from "@/data/status-page-history";
import type { UptimeMode } from "@/data/uptime-calculation.client";
import { usePaged } from "@/hooks/use-paged";
import {
  formatDurationShort,
  inTimeZone,
  truncatePercentage,
} from "@/lib/formatter";

import { HistoryItemLegend, HistoryItemRow } from "./history-item-row";

const pct = (v: number | null | undefined) =>
  v === null || v === undefined ? "—" : `${truncatePercentage(v)}%`;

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

/** The figures of the selected month. */
function HistoryFigures({
  sla,
  isPreview,
  uptime,
  missed,
  judged,
  downtime,
  items,
  components,
}: {
  sla?: HistorySla | null;
  isPreview: boolean;
  uptime: number | null;
  /** components under the target that month, of the `judged` ones with data */
  missed: number;
  judged: number;
  downtime: string;
  items: HistoryItem[];
  components: number;
}) {
  const count = (kind: HistoryItem["kind"]) =>
    items.filter((item) => item.kind === kind).length;
  return (
    <MetricStrip>
      <MetricStripRow>
        <MetricStripItem>
          <MetricStripLabel>Uptime</MetricStripLabel>
          <MetricStripValue>
            {pct(uptime)}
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
        {sla ? (
          <MetricStripItem>
            <MetricStripLabel>Below target</MetricStripLabel>
            <MetricStripValue>
              {missed > 0 ? <Text tone="destructive">{missed}</Text> : missed}
              <MetricStripAside wide below>
                of {judged} {judged === 1 ? "component" : "components"}
              </MetricStripAside>
            </MetricStripValue>
          </MetricStripItem>
        ) : null}
        {[
          ["Downtime", downtime],
          ["Events", String(count("event"))],
          ["Excused", String(count("excused"))],
          ["Windows", String(count("window"))],
          ["Components", String(components)],
        ].map(([label, value]) => (
          <MetricStripItem key={label}>
            <MetricStripLabel>{label}</MetricStripLabel>
            <MetricStripValue>{value}</MetricStripValue>
          </MetricStripItem>
        ))}
      </MetricStripRow>
    </MetricStrip>
  );
}

const PAGE_SIZE = 10;

export function HistoryOverview({
  rows,
  months,
  month,
  onMonthChange,
  timeZone,
  mode,
  isPreview,
  sla,
}: {
  /** with a policy each component month is judged against its target */
  sla?: HistorySla | null;
  rows: HistoryRow[];
  /** oldest first, the last one in progress */
  months: string[];
  /** YYYY-MM zoomed into; null or outside `months`, the month in progress */
  month: string | null;
  onMonthChange: (month: string | null) => void;
  timeZone: string;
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
  const pageDowns = desc.map((key) =>
    downtimeMinutes(pageMonthUptime(rows, key), key, timeZone),
  );
  const target = sla?.policy.target ?? null;
  const missed = (value: number | null | undefined) =>
    target !== null &&
    value !== null &&
    value !== undefined &&
    !meetsSlaTarget(value, target);
  const selectedValues = rows.flatMap((row) => {
    const value = row.months[selected];
    return value ? [value.percentage] : [];
  });
  // under the target in the selected month first, so a miss is never on a later page
  const ordered = useMemo(() => {
    if (target === null) return rows;
    const under = (row: HistoryRow) => {
      const value = row.months[selected]?.percentage;
      return value !== undefined && !meetsSlaTarget(value, target);
    };
    return [...rows.filter(under), ...rows.filter((row) => !under(row))];
  }, [rows, selected, target]);
  const table = useReactTable({
    data: ordered,
    columns,
    initialState: { pagination: { pageIndex: 0, pageSize: PAGE_SIZE } },
    getRowId: (row) => String(row.component.id),
    getCoreRowModel: getCoreRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
  });
  const index = desc.indexOf(selected);
  const monthItems = eventsForMonth(items, selected, timeZone);
  const estimate = rows.some((row) => row.unit !== "time");
  const monthLabel = (key: string, i: number) => {
    const year = key.slice(0, 4);
    // only where the months cross into an older year
    const showYear = i > 0 && desc[i - 1].slice(0, 4) !== year;
    return (
      <>
        {format(monthKeyToDate(key), "MMM")}
        {showYear ? <MonthStripYear>{year}</MonthStripYear> : null}
      </>
    );
  };

  return (
    <>
      <Activity>
        <ActivityHeader>
          <ActivityTitle>{monthKeyToFullLabel(selected)}</ActivityTitle>
          {index === 0 ? <ActivityPeriod>In progress</ActivityPeriod> : null}
        </ActivityHeader>
        <HistoryFigures
          sla={sla}
          isPreview={isPreview}
          uptime={pageMonthUptime(rows, selected)}
          missed={selectedValues.filter(missed).length}
          judged={selectedValues.length}
          downtime={formatDowntime(pageDowns[index], estimate)}
          items={monthItems}
          components={rows.length}
        />
      </Activity>
      <MonthTable footer={<DataTablePaginationSimple table={table} />}>
        <TableHeader>
          <MonthTableRow>
            <MonthTableHead name>Component</MonthTableHead>
            {desc.map((key, i) => (
              <MonthTableHead key={key} selected={key === selected}>
                <MonthTableMonth
                  aria-label={monthKeyToFullLabel(key)}
                  aria-pressed={key === selected}
                  onClick={() => setSelected(key)}
                >
                  {monthLabel(key, i)}
                </MonthTableMonth>
              </MonthTableHead>
            ))}
            <MonthTableHead>Total</MonthTableHead>
          </MonthTableRow>
        </TableHeader>
        <TableBody>
          {table.getRowModel().rows.map(({ original: row }) => (
            <MonthTableRow key={row.component.id}>
              <MonthTableCell name title={row.component.name}>
                {row.component.name}
              </MonthTableCell>
              {desc.map((key) => {
                const value = row.months[key]?.percentage ?? null;
                return (
                  <MonthTableCell
                    key={key}
                    selected={key === selected}
                    tone={
                      value === null
                        ? "faint"
                        : missed(value)
                          ? "destructive"
                          : "foreground"
                    }
                    title={
                      value === null
                        ? undefined
                        : `${formatDowntime(downtimeMinutes(value, key, timeZone), row.unit !== "time")} down${missed(value) ? ", target missed" : ""}`
                    }
                  >
                    {pct(value)}
                  </MonthTableCell>
                );
              })}
              <MonthTableCell
                tone={
                  !row.total
                    ? "faint"
                    : missed(row.total.percentage)
                      ? "destructive"
                      : "foreground"
                }
              >
                {pct(row.total?.percentage)}
              </MonthTableCell>
            </MonthTableRow>
          ))}
        </TableBody>
      </MonthTable>
      <Text as="p" tone="muted" size="sm">
        Pick a month for its days and events.
        {sla
          ? ` A component's month under ${formatSlaTarget(sla.policy.target)} is marked red.`
          : ""}
      </Text>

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
            {pct(pageMonthUptime(rows, selected))} ·{" "}
            {formatDowntime(pageDowns[index], estimate)} down
            {sla && selectedValues.length > 0
              ? ` · target ${formatSlaTarget(sla.policy.target)} ${selectedValues.some(missed) ? "missed" : "met"}`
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
    </>
  );
}
