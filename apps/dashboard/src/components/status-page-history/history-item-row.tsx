"use client";

import { Text } from "@openstatus/ui/components/custom/text";
import { useParams } from "next/navigation";

import { StatusBars } from "@/components/common/status/bars";
import { StatusDot } from "@/components/common/status/dot";
import {
  EventRow,
  EventRowActions,
  EventRowContent,
  EventRowDate,
  EventRowDuration,
  EventRowMeta,
  EventRowStatus,
  EventRowMetaFolded,
  EventRowTag,
  EventRowTitle,
} from "@/components/content/detail/event-list";
import {
  HistoryDot,
  HistoryLegend,
  HistoryLegendGroup,
  HistoryLegendItem,
} from "@/components/content/history/history";
import { entityKinds } from "@/data/entity-refs.client";
import { downtimeActivity } from "@/data/incidents.client";
import type { HistoryItem, HistoryItemKind } from "@/data/status-page-history";
import {
  EXCUSE_EFFECT_SHORT,
  type UptimeMode,
} from "@/data/uptime-calculation.client";
import { formatDurationShort, formatWindow } from "@/lib/formatter";

const durationOf = (item: HistoryItem) =>
  (item.to ?? new Date()).getTime() - item.from.getTime();

/** Same indicator + label as the feature rows with `kind`. */
function HistoryItemStatus({ item }: { item: HistoryItem }) {
  if (item.kind === "window") {
    return (
      <EventRowStatus>
        <HistoryDot kind="window" />
        <Text>Window</Text>
      </EventRowStatus>
    );
  }
  const { level } = downtimeActivity(durationOf(item));
  if (item.kind === "excused") {
    // excused downtime drops the failure color, like MonitorIncidentRow
    return (
      <EventRowStatus>
        <StatusBars level={level} variant="default" />
        <Text>Excused</Text>
      </EventRowStatus>
    );
  }
  const { event } = item;
  if (event.type === "maintenance") {
    return (
      <EventRowStatus>
        <StatusDot variant="info" />
        <Text>Maintenance</Text>
      </EventRowStatus>
    );
  }
  if (event.type === "report") {
    return (
      <EventRowStatus>
        <StatusBars
          level={event.status === "error" ? 3 : 2}
          variant={event.status === "error" ? "destructive" : "warning"}
        />
        <Text>Report</Text>
      </EventRowStatus>
    );
  }
  return (
    <EventRowStatus>
      <StatusBars
        level={level}
        variant={level === 3 ? "destructive" : "warning"}
      />
      <Text>Outage</Text>
    </EventRowStatus>
  );
}

function title(item: HistoryItem): string {
  if (item.kind === "event") return item.event.name;
  if (item.kind === "window") return item.window.title;
  // an excused outage has no title; its component is the entry, as on Outages
  return item.components[0] ?? "";
}

function href(item: HistoryItem, pageId: string): string | undefined {
  if (item.kind === "window") return entityKinds.maintenanceWindow.href();
  if (item.kind === "excused" || item.event.type === "incident") {
    return item.monitorId !== null
      ? `/monitors/${item.monitorId}/outages`
      : undefined;
  }
  if (item.event.type === "report") {
    return `/status-pages/${pageId}/status-reports/${item.event.id}`;
  }
  return `/status-pages/${pageId}/maintenances/${item.event.id}`;
}

export function HistoryItemRow({
  item,
  mode,
  timeZone,
}: {
  item: HistoryItem;
  mode: UptimeMode;
  /** the zone the month was grouped in, so a row never shows a neighbouring month */
  timeZone: string;
}) {
  const { id: pageId } = useParams<{ id: string }>();
  const meta = [
    item.kind === "excused" ? null : item.components.join(", "),
    item.kind === "excused" ? (item.outage.reason ?? "No reason") : null,
    item.kind === "excused" ? EXCUSE_EFFECT_SHORT[mode] : null,
    item.kind === "window"
      ? item.window.mode === "pause"
        ? "checks paused"
        : "alerts muted"
      : null,
    item.to ? formatWindow(item.from, item.to, timeZone) : "ongoing",
  ].filter((m): m is string => m !== null);

  return (
    <EventRow>
      <EventRowDate date={item.from} timeZone={timeZone} />
      <HistoryItemStatus item={item} />
      <EventRowContent>
        <EventRowTitle href={href(item, pageId)}>{title(item)}</EventRowTitle>
        <EventRowMeta>
          {meta.map((m, i) => (
            <Text key={m}>
              {i === 0 && item.kind !== "event" ? (
                <EventRowMetaFolded>Dashboard only</EventRowMetaFolded>
              ) : null}
              {m}
            </Text>
          ))}
        </EventRowMeta>
      </EventRowContent>
      {item.kind !== "event" ? (
        <EventRowActions>
          <EventRowTag title="Not shown on the public status page">
            Dashboard only
          </EventRowTag>
        </EventRowActions>
      ) : null}
      <EventRowDuration>
        {formatDurationShort(durationOf(item))}
      </EventRowDuration>
    </EventRow>
  );
}

const LEGEND: { label: string; kinds: [HistoryItemKind, string][] }[] = [
  {
    label: "Public",
    kinds: [
      ["incident", "Outage"],
      ["report", "Status report"],
      ["maintenance", "Maintenance"],
    ],
  },
  {
    label: "Dashboard only",
    kinds: [
      ["excused", "Excused outage"],
      ["window", "Maintenance window"],
    ],
  },
];

export function HistoryItemLegend({ strip }: { strip?: boolean }) {
  return (
    <HistoryLegend strip={strip}>
      {LEGEND.map((group, i) => (
        <HistoryLegendGroup
          key={group.label}
          label={group.label}
          divided={i > 0}
        >
          {group.kinds.map(([kind, label]) => (
            <HistoryLegendItem key={kind}>
              <HistoryDot kind={kind} />
              {label}
            </HistoryLegendItem>
          ))}
        </HistoryLegendGroup>
      ))}
    </HistoryLegend>
  );
}
