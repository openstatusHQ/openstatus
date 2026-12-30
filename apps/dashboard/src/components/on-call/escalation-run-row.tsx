"use client";

import type { RouterOutputs } from "@openstatus/api";
import { Text } from "@openstatus/ui/components/custom/text";

import { StatusDot, type StatusVariant } from "@/components/common/status/dot";
import {
  EventRow,
  EventRowContent,
  EventRowDate,
  EventRowDuration,
  EventRowMeta,
  EventRowStatus,
  EventRowTitle,
} from "@/components/content/detail/event-list";
import { severityVariant } from "@/lib/escalation-path/marks";
import { formatDurationShort } from "@/lib/formatter";

type Run = NonNullable<RouterOutputs["escalationPath"]["listRuns"]>[number];

// how a run ended, or that it has not: someone took it (good), it ran out
// unanswered (worth a look), it broke (bad)
const STATUS: Record<Run["status"], { label: string; variant: StatusVariant }> =
  {
    running: { label: "Running", variant: "info" },
    acknowledged: { label: "Acknowledged", variant: "success" },
    resolved: { label: "Resolved", variant: "success" },
    completed: { label: "Unanswered", variant: "warning" },
    canceled: { label: "Canceled", variant: "default" },
    failed: { label: "Failed", variant: "destructive" },
  };

/** One run of a path in a feed: when it started, how it ended, how long it took. */
export function EscalationRunRow({
  run,
  pathName,
}: {
  run: Run;
  /** Undefined once the path is deleted. */
  pathName: string | undefined;
}) {
  const { label, variant } = STATUS[run.status];
  const end =
    run.acknowledgedAt ?? run.resolvedAt ?? run.canceledAt ?? run.completedAt;
  return (
    <EventRow>
      <EventRowDate date={run.createdAt} />
      <EventRowStatus>
        <StatusDot variant={variant} />
        <Text>{label}</Text>
      </EventRowStatus>
      <EventRowContent>
        <EventRowTitle
          href={
            pathName === undefined
              ? undefined
              : `/on-call/escalation-paths/${run.pathId}`
          }
        >
          {run.title}
        </EventRowTitle>
        <EventRowMeta>
          <Text>
            <StatusDot shape="square" variant={severityVariant(run.severity)} />{" "}
            {run.severity}
          </Text>
          <Text>{pathName ?? "Deleted path"}</Text>
          {run.lastError ? <Text>{run.lastError}</Text> : null}
        </EventRowMeta>
      </EventRowContent>
      <EventRowDuration>
        {end
          ? formatDurationShort(end.getTime() - run.createdAt.getTime())
          : null}
      </EventRowDuration>
    </EventRow>
  );
}
