"use client";

import { Calendar, ListFilter, Success } from "@openstatus/icons";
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
import { useMemo, useState } from "react";

import {
  MetricStrip,
  MetricStripAside,
  MetricStripButton,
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
  MonthTableHint,
  MonthTableMonth,
  MonthTableRow,
} from "@/components/content/history/month-table";
import {
  EmptyStateContainer,
  EmptyStateDescription,
  EmptyStateMedia,
  EmptyStateTitle,
} from "@/components/content/layout/empty-state";
import { columns } from "@/components/data-table/uptime-history/columns";
import { DataTablePaginationSimple } from "@/components/ui/data-table/data-table-pagination";
import {
  isBelowThreshold,
  thresholdNote,
  thresholdTone,
} from "@/data/history-highlight.client";
import {
  type HistoryEvent,
  type HistoryItem,
  type HistoryRow,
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
  threshold,
  isPreview,
  uptime,
  missed,
  judged,
  filtering,
  onFilteringChange,
  downtime,
  items,
  components,
}: {
  threshold: number | null;
  isPreview: boolean;
  uptime: number | null;
  /** components under the threshold that month, of the `judged` ones with data */
  missed: number;
  judged: number;
  /** the table shows only the components under the threshold */
  filtering: boolean;
  onFilteringChange: (filtering: boolean) => void;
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
            <MetricStripAside wide below>
              <Badge variant={isPreview ? "secondary" : "outline"}>
                {isPreview ? "Preview" : "Public"}
              </Badge>
            </MetricStripAside>
          </MetricStripValue>
        </MetricStripItem>
        {threshold === null ? null : missed > 0 ? (
          // a filter like the monitor list's cards: press to keep only these rows
          <MetricStripButton
            aria-pressed={filtering}
            onClick={() => onFilteringChange(!filtering)}
          >
            <MetricStripLabel>
              Below {threshold}%
              {filtering ? <Success aria-hidden /> : <ListFilter aria-hidden />}
            </MetricStripLabel>
            <MetricStripValue>
              <Text tone="destructive">{missed}</Text>
              <MetricStripAside wide below>
                of {judged} {judged === 1 ? "component" : "components"}
              </MetricStripAside>
            </MetricStripValue>
          </MetricStripButton>
        ) : (
          <MetricStripItem>
            <MetricStripLabel>Below {threshold}%</MetricStripLabel>
            <MetricStripValue>
              {missed}
              <MetricStripAside wide below>
                of {judged} {judged === 1 ? "component" : "components"}
              </MetricStripAside>
            </MetricStripValue>
          </MetricStripItem>
        )}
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
  threshold,
}: {
  /** percent under which a component month reads red; null for none */
  threshold: number | null;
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
  const missed = (value: number | null | undefined) =>
    isBelowThreshold(value, threshold);
  const selectedValues = rows.flatMap((row) => {
    const value = row.months[selected];
    return value ? [value.percentage] : [];
  });
  const missedCount = selectedValues.filter(missed).length;
  const [onlyBelow, setOnlyBelow] = useState(false);
  // a month without a miss has nothing to filter to, so it shows every row
  const filtering = onlyBelow && missedCount > 0;
  // rows keep the page's order in every month: a miss shows as a red cell and
  // in the "Below" tile, not by moving rows. Pressing that tile keeps only them.
  const shown = useMemo(
    () =>
      filtering
        ? rows.filter((row) =>
            isBelowThreshold(row.months[selected]?.percentage, threshold),
          )
        : rows,
    [rows, selected, threshold, filtering],
  );
  const table = useReactTable({
    data: shown,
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
    // only where the months cross into a new year
    const showYear = i > 0 && months[i - 1].slice(0, 4) !== year;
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
          threshold={threshold}
          isPreview={isPreview}
          uptime={pageMonthUptime(rows, selected)}
          missed={missedCount}
          judged={selectedValues.length}
          filtering={filtering}
          onFilteringChange={setOnlyBelow}
          downtime={formatDowntime(pageDowns[index], estimate)}
          items={monthItems}
          components={rows.length}
        />
      </Activity>
      {rows.length === 0 ? (
        <EmptyStateContainer>
          <EmptyStateMedia>
            <Calendar />
          </EmptyStateMedia>
          <EmptyStateTitle>No components</EmptyStateTitle>
          <EmptyStateDescription>
            Add components to the page to track their uptime.
          </EmptyStateDescription>
        </EmptyStateContainer>
      ) : (
        <MonthTable
          footer={
            <>
              <DataTablePaginationSimple table={table} />
              <MonthTableHint>
                Pick a month for its days and events.
                {threshold !== null
                  ? ` A component's month reads green at ${threshold}% or above, red below.`
                  : ""}
              </MonthTableHint>
            </>
          }
        >
          <TableHeader>
            <MonthTableRow>
              <MonthTableHead name>Component</MonthTableHead>
              {/* left to right in time: oldest first, the latest by Total */}
              {months.map((key, i) => (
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
                {months.map((key) => {
                  const value = row.months[key]?.percentage ?? null;
                  return (
                    <MonthTableCell
                      key={key}
                      selected={key === selected}
                      tone={thresholdTone(value, threshold)}
                      note={thresholdNote(value, threshold)}
                      title={
                        value === null
                          ? undefined
                          : `${formatDowntime(downtimeMinutes(value, key, timeZone), row.unit !== "time")} down${missed(value) ? `, below ${threshold}%` : ""}`
                      }
                    >
                      {pct(value)}
                    </MonthTableCell>
                  );
                })}
                <MonthTableCell
                  tone={thresholdTone(row.total?.percentage, threshold)}
                  note={thresholdNote(row.total?.percentage, threshold)}
                >
                  {pct(row.total?.percentage)}
                </MonthTableCell>
              </MonthTableRow>
            ))}
          </TableBody>
        </MonthTable>
      )}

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
          // from the period's first day: nothing older is loaded
          range={{ from: monthKeyToDate(months[0]) }}
          title="All components"
          footer={<HistoryItemLegend strip />}
        />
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
