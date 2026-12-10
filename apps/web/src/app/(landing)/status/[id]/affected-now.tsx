"use client";

import { Text } from "@openstatus/ui/components/custom/text";
import { useQuery } from "@tanstack/react-query";

import {
  formatRelative,
  isFresh,
  isProblem,
  problemRank,
} from "@/app/(landing)/status/utils";
import { StatusSection } from "@/components/content/status/directory";
import { ServiceStatusLabel } from "@/components/content/status/external-service-pill";
import {
  StatusMoreLink,
  StatusRow,
  StatusRowDetail,
  StatusRowGroup,
  StatusRowList,
} from "@/components/content/status/service";
import { useTRPC } from "@/lib/trpc/client";

const AFFECTED_SHOWN = 8;

export function AffectedNow({
  slug,
  serviceName,
  statusPageUrl,
  days,
}: {
  slug: string;
  serviceName: string;
  statusPageUrl: string;
  days: number;
}) {
  const trpc = useTRPC();
  const { data: components } = useQuery(
    trpc.externalService.components.queryOptions({
      slug,
      days,
    }),
  );
  const { data: incidents } = useQuery(
    trpc.externalService.incidents.queryOptions({ slug }),
  );
  if (!components || !incidents) return null;

  // Only fresh readings count as "right now"; the list keeps components
  // seen in the last 24h, so an old outage could otherwise linger here.
  const affected = components.components
    .filter((c) => isFresh(c.lastFetchedAt) && isProblem(c))
    .sort((a, b) => problemRank(b) - problemRank(a) || a.position - b.position);
  const active = incidents.incidents.filter((i) => !i.resolvedAt);

  if (affected.length === 0 && active.length === 0) return null;

  return (
    <StatusSection
      id="affected"
      title="What's affected right now"
      count={affected.length > 0 ? String(affected.length) : undefined}
    >
      {active.length > 0 ? (
        <StatusRowList>
          {active.map((inc) => (
            <StatusRow
              key={inc.id}
              href={inc.shortlink ?? `${statusPageUrl}/incidents/${inc.id}`}
              external
            >
              <Text tone="foreground" weight="medium" truncate>
                {inc.name}
              </Text>
              <Text tone="warning" size="xs" transform="capitalize">
                {inc.status.replaceAll("_", " ")}
              </Text>
              <StatusRowDetail>
                Open incident on {serviceName}&apos;s status page, started{" "}
                {formatRelative(Date.parse(inc.startedAt ?? inc.createdAt))}
              </StatusRowDetail>
            </StatusRow>
          ))}
        </StatusRowList>
      ) : null}
      {affected.length > 0 ? (
        <StatusRowList>
          {affected.slice(0, AFFECTED_SHOWN).map((c) => (
            <StatusRow key={c.id} href={`/status/${slug}/${c.slug}`}>
              <Text truncate>
                {c.groupName ? (
                  <StatusRowGroup>{c.groupName} / </StatusRowGroup>
                ) : null}
                <Text tone="foreground" weight="medium">
                  {c.name}
                </Text>
              </Text>
              <ServiceStatusLabel
                indicator={c.indicator}
                status={c.status}
                align="right"
              />
            </StatusRow>
          ))}
        </StatusRowList>
      ) : null}
      {affected.length > AFFECTED_SHOWN ? (
        <StatusMoreLink href="#components">
          and {affected.length - AFFECTED_SHOWN} more, see all components
        </StatusMoreLink>
      ) : null}
    </StatusSection>
  );
}
