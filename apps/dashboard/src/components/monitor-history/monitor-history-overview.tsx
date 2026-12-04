"use client";

import { Calendar } from "@openstatus/icons";
import { StatusBarEvent } from "@openstatus/ui/components/blocks/status-bar";
import { StatusCalendar } from "@openstatus/ui/components/blocks/status-calendar";
import { Text } from "@openstatus/ui/components/custom/text";
import { Tabs, TabsList, TabsTrigger } from "@openstatus/ui/components/ui/tabs";
import { format } from "date-fns";
import { useMemo } from "react";

import {
  MetricStrip,
  MetricStripAside,
  MetricStripLabel,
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
import { MonitorIncidentRow } from "@/components/monitor-incidents/monitor-incident-row";
import { dayKey } from "@/data/activity.client";
import {
  type CheckSource,
  type HistoryDay,
  type HistoryMonth,
  type HistorySource,
  type MonitorHistoryIncident,
  checkMarkers,
  checkSuccess,
  checksTotal,
  failedShare,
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
  /** SLA target in percent; values under it read as missed */
  target?: number | null;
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

  const maxDown = Math.max(1, ...months.map((m) => m.downtimeMs));
  const maxFailed = Math.max(
    Number.EPSILON,
    ...months.map((m) => (source === "outages" ? 0 : failedShare(m[source]))),
  );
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
      <Activity>
        <ActivityHeader>
          <ActivityTitle>
            {source === "outages"
              ? "Downtime by month"
              : `Failed ${source} by month`}
          </ActivityTitle>
          <Tabs
            value={source}
            onValueChange={(v) => onSourceChange(v as HistorySource)}
          >
            <TabsList>
              <TabsTrigger value="outages">Outages</TabsTrigger>
              <TabsTrigger value="requests">Requests</TabsTrigger>
              {showRuns ? <TabsTrigger value="runs">Runs</TabsTrigger> : null}
            </TabsList>
          </Tabs>
        </ActivityHeader>
        <MetricStrip>
          <MonthStripRow count={months.length}>
            {months.map((m, i) => {
              const year = m.key.slice(0, 4);
              // only where the strip crosses into an older year
              const showYear = i > 0 && months[i - 1].key.slice(0, 4) !== year;
              const c = source === "outages" ? null : m[source];
              const ratio =
                source === "outages"
                  ? m.downtimeMs / maxDown
                  : failedShare(c) / maxFailed;
              const value =
                source === "outages"
                  ? formatDowntime(m.downtimeMs)
                  : formatAvailability(checkSuccess(c));
              const success = checkSuccess(c);
              const missed =
                source === "outages"
                  ? m.met === false
                  : target !== null && success !== null && success < target;
              return (
                <MonthStripButton
                  key={m.key}
                  aria-pressed={m === selected}
                  aria-label={`${monthKeyToFullLabel(m.key)}: ${value}${missed ? ", target missed" : ""}`}
                  onClick={() => setSelected(m.key)}
                >
                  <MetricStripLabel>
                    {format(monthKeyToDate(m.key), "MMM")}
                    {showYear ? <MonthStripYear>{year}</MonthStripYear> : null}
                  </MetricStripLabel>
                  <MonthStripBar
                    ratio={ratio > 0 ? ratio : null}
                    selected={m === selected}
                  />
                  <MonthStripValue>
                    {missed ? <Text tone="destructive">{value}</Text> : value}
                    {c && c.error > 0 ? (
                      <MetricStripAside wide>
                        {formatNumber(c.error)}
                      </MetricStripAside>
                    ) : null}
                    {source === "outages" && m.incidents.length > 0 ? (
                      <MonthStripDots inline>
                        {m.incidents.map((incident) => (
                          <HistoryDot
                            key={incident.id}
                            kind={incident.excusedAt ? "excused" : "incident"}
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

      {selected ? (
        <>
          <Activity>
            <ActivityHeader>
              <ActivityTitle>Activity</ActivityTitle>
              {source !== "outages" ? (
                <ActivityPeriod>
                  Amber: some failed · Red: over 5% failed
                </ActivityPeriod>
              ) : null}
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
