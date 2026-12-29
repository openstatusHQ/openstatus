"use client";

import { Calendar } from "@openstatus/icons";
import { StatusBarEvent } from "@openstatus/ui/components/blocks/status-bar";
import { StatusCalendar } from "@openstatus/ui/components/blocks/status-calendar";
import { Text } from "@openstatus/ui/components/custom/text";
import { TableBody, TableHeader } from "@openstatus/ui/components/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@openstatus/ui/components/ui/tabs";
import { format } from "date-fns";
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
import {
  DayBreakdown,
  DayBreakdownRow,
  HistoryDot,
  HistoryLegend,
  HistoryLegendItem,
  MonthStripYear,
} from "@/components/content/history/history";
import {
  MonthTable,
  MonthTableCell,
  MonthTableHead,
  MonthTableHint,
  MonthTableMonth,
  MonthTableRow,
} from "@/components/content/history/month-table";
import {
  EmptyStateDescription,
  EmptyStateMedia,
  EmptyStateTitle,
} from "@/components/content/layout/empty-state";
import { MonitorIncidentRow } from "@/components/monitor-incidents/monitor-incident-row";
import { dayKey } from "@/data/activity.client";
import {
  isBelowThreshold,
  thresholdNote,
  thresholdTone,
} from "@/data/history-highlight.client";
import {
  type CheckSource,
  type Checks,
  type HistoryDay,
  type HistoryMonth,
  type HistorySource,
  type MonitorHistoryIncident,
  checkMarkers,
  checkSuccess,
  checksTotal,
  historyDays,
  historySourceLabel,
  isCheckMarker,
  outageDurations,
  outageMarkers,
} from "@/data/monitor-history.client";
import { formatAvailability } from "@/data/monitor-report.client";
import {
  monthKeyToDate,
  monthKeyToFullLabel,
} from "@/data/status-page-history";
import type { CheckCounts } from "@/data/uptime-history.client";
import { usePaged } from "@/hooks/use-paged";
import { formatDurationShort, formatNumber } from "@/lib/formatter";

const formatDowntime = (ms: number) => (ms > 0 ? formatDurationShort(ms) : "—");

function checksLine(c: CheckCounts | null, source: CheckSource) {
  const total = c ? checksTotal(c) : 0;
  if (!c || total === 0) return `No ${source}`;
  return `${formatAvailability(checkSuccess(c))} · ${formatNumber(c.error)} of ${formatNumber(total)} failed`;
}

function outageLine(outage: HistoryDay["outage"]) {
  if (!outage) return "None";
  const parts = [];
  if (outage.count > 0) {
    parts.push(
      `${formatDurationShort(outage.downtimeMs)} down`,
      `${outage.count} ${outage.count === 1 ? "outage" : "outages"}`,
    );
  }
  if (outage.excused > 0) parts.push(`${outage.excused} excused`);
  return parts.join(" · ");
}

function DayCard({
  day,
  source,
  showRuns,
}: {
  day: HistoryDay;
  source: HistorySource;
  showRuns: boolean;
}) {
  const rows: [HistorySource, string][] = [
    ["outages", outageLine(day.outage)],
    ["requests", checksLine(day.requests, "requests")],
  ];
  if (showRuns) rows.push(["runs", checksLine(day.runs, "runs")]);
  return (
    <DayBreakdown>
      {rows.map(([key, value]) => (
        <DayBreakdownRow
          key={key}
          label={historySourceLabel[key]}
          active={key === source}
        >
          {value}
        </DayBreakdownRow>
      ))}
    </DayBreakdown>
  );
}

/** Red when a threshold is set and the value is under it. */
function Judged({
  value,
  target,
  children,
}: {
  value: number | null;
  target: number | null;
  children: React.ReactNode;
}) {
  return isBelowThreshold(value, target) ? (
    <Text tone="destructive">{children}</Text>
  ) : (
    children
  );
}

function ChecksItem({
  label,
  checks,
  target,
}: {
  label: string;
  checks: Checks | null;
  /** highlight threshold in percent */
  target: number | null;
}) {
  const success = checkSuccess(checks);
  return (
    <MetricStripItem>
      <MetricStripLabel>{label}</MetricStripLabel>
      <MetricStripValue>
        <Judged value={success} target={target}>
          {formatAvailability(success)}
        </Judged>
        {checks && checks.error > 0 ? (
          <MetricStripAside wide below>
            {formatNumber(checks.error)} failed
          </MetricStripAside>
        ) : null}
      </MetricStripValue>
    </MetricStripItem>
  );
}

// keyed by month so paging restarts when the month changes
function MonthOutageList({
  incidents,
}: {
  incidents: MonitorHistoryIncident[];
}) {
  const paged = usePaged(incidents);
  return (
    <EventList>
      {paged.visible.map((incident) => (
        <MonitorIncidentRow key={incident.id} incident={incident} />
      ))}
      {paged.hasMore ? (
        <EventListMore onClick={paged.showMore}>Show older</EventListMore>
      ) : null}
    </EventList>
  );
}

export function MonitorHistoryOverview({
  title,
  months,
  incidents,
  requests,
  runs,
  showRuns,
  source,
  onSourceChange,
  month,
  onMonthChange,
  now,
  target = null,
  totals,
  showChecks = true,
}: {
  title: string;
  /** newest first, the first one in progress */
  months: HistoryMonth[];
  incidents: MonitorHistoryIncident[];
  requests: CheckCounts[];
  runs: CheckCounts[];
  showRuns: boolean;
  source: HistorySource;
  onSourceChange: (source: HistorySource) => void;
  /** YYYY-MM; null or outside `months`, the latest */
  month: string | null;
  onMonthChange: (month: string | null) => void;
  /** keeps an ongoing outage growing and today current */
  now: Date;
  /** percent under which a month reads red; null for none */
  target?: number | null;
  /** the whole period, for the Total column */
  totals: {
    availability: number | null;
    requests: Checks | null;
    runs: Checks | null;
  };
  /** false hides the requests and runs figures of the selected month */
  showChecks?: boolean;
}) {
  const selected = months.find((m) => m.key === month) ?? months[0];
  const index = months.indexOf(selected);
  // the table reads left to right in time: oldest first, the latest by Total
  const columns = months.toReversed();
  // the month in progress drops out of the URL
  const setSelected = (key: string) =>
    onMonthChange(key === months[0]?.key ? null : key);

  const counts = source === "runs" ? runs : requests;
  const markers = useMemo(
    () =>
      source === "outages"
        ? outageMarkers(incidents, now)
        : checkMarkers(counts, source),
    [source, incidents, counts, now],
  );
  const dayOf = useMemo(
    () => historyDays(incidents, requests, runs, now),
    [incidents, requests, runs, now],
  );

  const rows: {
    source: HistorySource;
    value: (m: HistoryMonth) => number | null;
    title: (m: HistoryMonth) => string | undefined;
    total: number | null;
  }[] = [
    {
      source: "outages",
      value: (m) => m.availability,
      title: (m) =>
        m.downtimeMs > 0
          ? `${formatDurationShort(m.downtimeMs)} down`
          : undefined,
      total: totals.availability,
    },
    ...(["requests", ...(showRuns ? ["runs" as const] : [])] as const).map(
      (key) => ({
        source: key,
        value: (m: HistoryMonth) => checkSuccess(m[key]),
        title: (m: HistoryMonth) => {
          const c = m[key];
          return c ? `${formatNumber(c.error)} ${key} failed` : undefined;
        },
        total: checkSuccess(totals[key]),
      }),
    ),
  ];
  // the active check source, or requests on the outages tab
  const emptySource: CheckSource = source === "runs" ? "runs" : "requests";
  const emptyChecks = selected?.[emptySource];
  const today = now.toISOString().slice(0, 10);
  const oldest = months.at(-1);
  const durations =
    source === "outages" && selected
      ? outageDurations(selected.incidents)
      : null;
  const hint = [
    durations
      ? `Longest ${formatDurationShort(durations.longestMs)} · MTTR ${formatDurationShort(durations.meanMs)}`
      : null,
    index === 0 ? "In progress" : null,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <>
      {selected ? (
        <Activity>
          <ActivityHeader>
            <ActivityTitle>{monthKeyToFullLabel(selected.key)}</ActivityTitle>
            {index === 0 ? <ActivityPeriod>In progress</ActivityPeriod> : null}
          </ActivityHeader>
          <MetricStrip>
            <MetricStripRow>
              <MetricStripItem>
                <MetricStripLabel>Availability</MetricStripLabel>
                <MetricStripValue>
                  <Judged value={selected.availability} target={target}>
                    {formatAvailability(selected.availability)}
                  </Judged>
                  <MetricStripAside wide below>
                    outages
                  </MetricStripAside>
                </MetricStripValue>
              </MetricStripItem>
              {showChecks ? (
                <>
                  <ChecksItem
                    label="Requests"
                    checks={selected.requests}
                    target={target}
                  />
                  {showRuns ? (
                    <ChecksItem
                      label="Runs"
                      checks={selected.runs}
                      target={target}
                    />
                  ) : null}
                </>
              ) : null}
              <MetricStripItem>
                <MetricStripLabel>Downtime</MetricStripLabel>
                <MetricStripValue>
                  {formatDowntime(selected.downtimeMs)}
                </MetricStripValue>
              </MetricStripItem>
              <MetricStripItem>
                <MetricStripLabel>Outages</MetricStripLabel>
                <MetricStripValue>{selected.incidents.length}</MetricStripValue>
              </MetricStripItem>
            </MetricStripRow>
          </MetricStrip>
        </Activity>
      ) : null}
      <MonthTable
        footer={
          <MonthTableHint>
            Pick a month for its days and outages.
            {target !== null
              ? ` A month reads green at ${target}% or above, red below.`
              : ""}
          </MonthTableHint>
        }
      >
        <TableHeader>
          <MonthTableRow>
            <MonthTableHead name>Measure</MonthTableHead>
            {columns.map((m, i) => {
              const year = m.key.slice(0, 4);
              // only where the months cross into a new year
              const showYear = i > 0 && columns[i - 1].key.slice(0, 4) !== year;
              return (
                <MonthTableHead key={m.key} selected={m === selected}>
                  <MonthTableMonth
                    aria-label={monthKeyToFullLabel(m.key)}
                    aria-pressed={m === selected}
                    onClick={() => setSelected(m.key)}
                  >
                    {format(monthKeyToDate(m.key), "MMM")}
                    {showYear ? <MonthStripYear>{year}</MonthStripYear> : null}
                  </MonthTableMonth>
                </MonthTableHead>
              );
            })}
            <MonthTableHead>Total</MonthTableHead>
          </MonthTableRow>
        </TableHeader>
        <TableBody>
          {rows.map((row) => (
            <MonthTableRow key={row.source}>
              <MonthTableCell name>
                {historySourceLabel[row.source]}
              </MonthTableCell>
              {columns.map((m) => {
                const value = row.value(m);
                return (
                  <MonthTableCell
                    key={m.key}
                    selected={m === selected}
                    tone={thresholdTone(value, target)}
                    note={thresholdNote(value, target)}
                    title={row.title(m)}
                  >
                    {formatAvailability(value)}
                  </MonthTableCell>
                );
              })}
              <MonthTableCell
                tone={thresholdTone(row.total, target)}
                note={thresholdNote(row.total, target)}
              >
                {formatAvailability(row.total)}
              </MonthTableCell>
            </MonthTableRow>
          ))}
        </TableBody>
      </MonthTable>

      {selected ? (
        <>
          <Activity>
            <ActivityHeader>
              <ActivityTitle>Activity</ActivityTitle>
              <Tabs
                value={source}
                onValueChange={(v) => onSourceChange(v as HistorySource)}
              >
                <TabsList>
                  <TabsTrigger value="outages">Outages</TabsTrigger>
                  <TabsTrigger value="requests">Requests</TabsTrigger>
                  {showRuns ? (
                    <TabsTrigger value="runs">Runs</TabsTrigger>
                  ) : null}
                </TabsList>
              </Tabs>
            </ActivityHeader>
            <StatusCalendar
              markers={markers}
              month={monthKeyToDate(selected.key)}
              onMonthChange={(m) => {
                const key = format(m, "yyyy-MM");
                if (months.some((x) => x.key === key)) setSelected(key);
              }}
              // from the period's first day: nothing older is loaded
              range={{ from: oldest ? monthKeyToDate(oldest.key) : undefined }}
              title={`${title} · ${historySourceLabel[source]}`}
              footer={
                <HistoryLegend strip>
                  {source === "outages" ? (
                    <HistoryLegendItem>
                      <HistoryDot kind="incident" />
                      Outage
                    </HistoryLegendItem>
                  ) : (
                    <>
                      <HistoryLegendItem>
                        <HistoryDot kind="report" />
                        Some failed
                      </HistoryLegendItem>
                      <HistoryLegendItem>
                        <HistoryDot kind="incident" />
                        Over 5% failed
                      </HistoryLegendItem>
                    </>
                  )}
                </HistoryLegend>
              }
              // check markers only tint the day; the day card carries their numbers
              renderMarkerRow={(marker) =>
                isCheckMarker(marker) ? null : (
                  <StatusBarEvent
                    type={marker.type}
                    name={marker.name}
                    from={marker.from}
                    to={marker.to}
                    status={marker.status}
                  />
                )
              }
              renderDayCard={(date) => {
                const key = dayKey(date);
                if (key > today) return null;
                return (
                  <DayCard
                    day={dayOf(key)}
                    source={source}
                    showRuns={showRuns}
                  />
                );
              }}
            />
          </Activity>

          <EventGroup>
            <EventGroupHeader>
              <EventGroupTitle>
                {monthKeyToFullLabel(selected.key)}
                <EventGroupCount>{selected.incidents.length}</EventGroupCount>
              </EventGroupTitle>
              {hint ? <EventGroupHint>{hint}</EventGroupHint> : null}
            </EventGroupHeader>
            <MonthOutageList
              key={selected.key}
              incidents={selected.incidents}
            />
            <EventGroupEmpty>
              <EmptyStateMedia>
                <Calendar />
              </EmptyStateMedia>
              <EmptyStateTitle>No outages this month</EmptyStateTitle>
              <EmptyStateDescription>
                {emptyChecks?.error
                  ? `${formatNumber(emptyChecks.error)} ${emptySource} failed without opening an outage.`
                  : "Nothing recorded."}
              </EmptyStateDescription>
            </EventGroupEmpty>
          </EventGroup>
        </>
      ) : null}
    </>
  );
}
