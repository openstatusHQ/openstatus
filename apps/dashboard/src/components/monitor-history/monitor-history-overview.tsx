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
  MonthStripYear,
} from "@/components/content/history/history";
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
import { MonitorIncidentRow } from "@/components/monitor-incidents/monitor-incident-row";
import { dayKey } from "@/data/activity.client";
import { isBelowThreshold } from "@/data/history-highlight.client";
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

  const belowNote = `below ${target}%`;
  const rows: {
    source: HistorySource;
    value: (m: HistoryMonth) => number | null;
    missed: (m: HistoryMonth) => boolean;
    title: (m: HistoryMonth) => string | undefined;
    total: number | null;
  }[] = [
    {
      source: "outages",
      value: (m) => m.availability,
      missed: (m) => isBelowThreshold(m.availability, target),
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
        missed: (m: HistoryMonth) =>
          isBelowThreshold(checkSuccess(m[key]), target),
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
  const periodStart = oldest ? `${oldest.key}-01` : today;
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
      <MonthTable>
        <TableHeader>
          <MonthTableRow>
            <MonthTableHead name>Measure</MonthTableHead>
            {months.map((m, i) => {
              const year = m.key.slice(0, 4);
              // only where the months cross into an older year
              const showYear = i > 0 && months[i - 1].key.slice(0, 4) !== year;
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
              {months.map((m) => {
                const value = row.value(m);
                return (
                  <MonthTableCell
                    key={m.key}
                    selected={m === selected}
                    tone={
                      value === null
                        ? "faint"
                        : row.missed(m)
                          ? "destructive"
                          : "foreground"
                    }
                    note={row.missed(m) ? belowNote : undefined}
                    title={row.title(m)}
                  >
                    {formatAvailability(value)}
                  </MonthTableCell>
                );
              })}
              <MonthTableCell
                tone={
                  row.total === null
                    ? "faint"
                    : isBelowThreshold(row.total, target)
                      ? "destructive"
                      : "foreground"
                }
                note={
                  isBelowThreshold(row.total, target) ? belowNote : undefined
                }
              >
                {formatAvailability(row.total)}
              </MonthTableCell>
            </MonthTableRow>
          ))}
        </TableBody>
      </MonthTable>
      <Text as="p" tone="muted" size="sm">
        Pick a month for its days and outages.
        {target !== null ? ` A month under ${target}% is marked red.` : ""}
      </Text>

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
              disableFuture
              title={`${title} · ${historySourceLabel[source]}`}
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
                if (key > today || key < periodStart) return null;
                return (
                  <DayCard
                    day={dayOf(key)}
                    source={source}
                    showRuns={showRuns}
                  />
                );
              }}
            />
            {source !== "outages" ? (
              <Text as="p" tone="muted" size="sm">
                Amber: some failed · Red: over 5% failed
              </Text>
            ) : null}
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
