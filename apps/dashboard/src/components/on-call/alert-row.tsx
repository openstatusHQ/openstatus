"use client";

import type { RouterOutputs } from "@openstatus/api";
import { Text } from "@openstatus/ui/components/custom/text";

import { StatusDot } from "@/components/common/status/dot";
import {
  EventRow,
  EventRowContent,
  EventRowDate,
  EventRowDuration,
  EventRowMeta,
  EventRowStatus,
  EventRowTitle,
} from "@/components/content/detail/event-list";
import { useNow } from "@/hooks/use-now";
import { severityVariant } from "@/lib/escalation-path/marks";
import { formatDurationShort } from "@/lib/formatter";

type Alert = NonNullable<RouterOutputs["alertSource"]["listAlerts"]>[number];

/** One alert in a feed: when it opened, its state, and how long it has fired. */
export function AlertRow({
  alert,
  sourceName,
}: {
  alert: Alert;
  /** Undefined once the source is deleted. */
  sourceName: string | undefined;
}) {
  const firing = alert.status === "firing";
  // the duration of a firing alert keeps counting
  const now = useNow(60_000);
  const end = alert.resolvedAt ?? (firing ? now : alert.lastSeenAt);
  return (
    <EventRow>
      <EventRowDate date={alert.firstSeenAt} />
      <EventRowStatus>
        <StatusDot variant={firing ? "destructive" : "success"} />
        <Text>{firing ? "Firing" : "Resolved"}</Text>
      </EventRowStatus>
      <EventRowContent>
        <EventRowTitle href={`/on-call/sources/${alert.sourceId}`}>
          {alert.title}
        </EventRowTitle>
        <EventRowMeta>
          {/* a square for a level, as on incidents; the round dot is a state */}
          <Text>
            <StatusDot
              shape="square"
              variant={severityVariant(alert.severity)}
            />{" "}
            {alert.severity}
          </Text>
          <Text>{sourceName ?? "Deleted source"}</Text>
          {alert.eventCount > 1 ? (
            <Text>{alert.eventCount} requests</Text>
          ) : null}
        </EventRowMeta>
      </EventRowContent>
      <EventRowDuration>
        {formatDurationShort(end.getTime() - alert.firstSeenAt.getTime())}
      </EventRowDuration>
    </EventRow>
  );
}
