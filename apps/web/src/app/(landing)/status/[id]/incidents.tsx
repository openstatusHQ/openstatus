"use client";

import { Text } from "@openstatus/ui/components/custom/text";
import { useQuery } from "@tanstack/react-query";

import { formatDuration } from "@/app/(landing)/status/utils";
import { AnswerLink } from "@/components/content/status/answer-box";
import { StatusSection } from "@/components/content/status/directory";
import {
  StatusRow,
  StatusRowImpact,
  StatusRowList,
} from "@/components/content/status/service";
import { useTRPC } from "@/lib/trpc/client";

// Year included: recent incidents can span New Year.
function shortDate(value: string): string {
  return new Date(value).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}

type IncidentRow = {
  id: string;
  name: string;
  impact?: string;
  shortlink?: string;
  startedAt?: string;
  createdAt: string;
  resolvedAt?: string | null;
};

export function IncidentRows({
  incidents,
  statusPageUrl,
}: {
  incidents: IncidentRow[];
  statusPageUrl: string;
}) {
  return (
    <StatusRowList>
      {incidents.map((inc) => {
        const started = inc.startedAt ?? inc.createdAt;
        const duration = inc.resolvedAt
          ? formatDuration(Date.parse(inc.resolvedAt) - Date.parse(started))
          : "ongoing";
        return (
          <StatusRow
            key={inc.id}
            href={inc.shortlink ?? `${statusPageUrl}/incidents/${inc.id}`}
            external
            layout="incident"
          >
            <Text tone="muted" size="sm" tabular>
              {shortDate(started)}
            </Text>
            <Text tone="foreground" truncate>
              {inc.name}
            </Text>
            <StatusRowImpact impact={inc.impact} />
            <Text
              tone={inc.resolvedAt ? "muted" : "warning"}
              size="xs"
              align="right"
              tabular
            >
              {duration}
            </Text>
          </StatusRow>
        );
      })}
    </StatusRowList>
  );
}

export type IncidentsProps = {
  slug: string;
  serviceName: string;
  statusPageUrl: string;
};

export function Incidents({
  slug,
  serviceName,
  statusPageUrl,
}: IncidentsProps) {
  const trpc = useTRPC();
  const { data, isError } = useQuery(
    trpc.externalService.incidents.queryOptions({ slug }),
  );
  if (!data && !isError) return null;

  return (
    <StatusSection
      id="incidents"
      title="Recent incidents"
      aside={
        <AnswerLink href={statusPageUrl} external>
          Full history
        </AnswerLink>
      }
    >
      {!data?.supported ? (
        <Text as="p" tone="muted">
          {serviceName}&apos;s incident history isn&apos;t available here. Check
          the official status page for past incidents.
        </Text>
      ) : data.incidents.length === 0 ? (
        <Text as="p" tone="muted">
          No {serviceName} incidents reported recently.
        </Text>
      ) : (
        <IncidentRows
          incidents={data.incidents}
          statusPageUrl={statusPageUrl}
        />
      )}
    </StatusSection>
  );
}
