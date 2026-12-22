"use client";

import { useQuery } from "@tanstack/react-query";

import { EventRowButton } from "@/components/content/detail/event-list";
import { useTRPC } from "@/lib/trpc/client";

import {
  DeclareIncidentButton,
  type DeclareSource,
} from "./declare-incident-button";

/** "Create incident" quick action on a downtime or status-report row, prefilled from it. */
export function DeclareFromRow({
  title,
  startedAt,
  source,
  statusReportId,
}: {
  title: string;
  startedAt: Date;
  source: DeclareSource;
  statusReportId?: number;
}) {
  const trpc = useTRPC();
  // A report can belong to one incident; declaring another would fail on submit.
  const { data: incidents } = useQuery({
    ...trpc.incident.list.queryOptions(),
    enabled: statusReportId !== undefined,
  });
  if (incidents?.some((i) => i.statusReport?.id === statusReportId)) {
    return null;
  }
  return (
    <DeclareIncidentButton
      source={source}
      defaultValues={{
        title,
        // epoch = legacy report without dates; prefill now instead
        startedAt: startedAt.getTime() === 0 ? new Date() : startedAt,
        ...(statusReportId ? { statusReportId: String(statusReportId) } : {}),
      }}
    >
      <EventRowButton variant="outline" onClick={(e) => e.stopPropagation()}>
        Create incident
      </EventRowButton>
    </DeclareIncidentButton>
  );
}
