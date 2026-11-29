"use client";

import {
  StatusComponentDescription,
  StatusComponentTitle,
} from "@openstatus/ui/components/blocks/status-component";
import {
  Status,
  StatusDescription,
  StatusHeader,
  StatusTitle,
} from "@openstatus/ui/components/blocks/status-layout";
import { Stack } from "@openstatus/ui/components/custom/stack";
import { useQuery } from "@tanstack/react-query";
import { useParams } from "next/navigation";

import {
  ChartAreaPercentiles,
  ChartAreaPercentilesSkeleton,
} from "../../../../../../components/content/chart/chart-area-percentiles";
import { StatusBlankMonitors } from "../../../../../../components/content/status/blank";
import {
  StatusCardLink,
  StatusContentStack,
  StatusMonitorCard,
} from "../../../../../../components/content/status/blocks";
import { useStatusPage } from "../../../../../../components/status-page/floating-button";
import { useTRPC } from "../../../../../../lib/trpc/client";

export default function Page() {
  const { domain } = useParams<{ domain: string }>();
  const trpc = useTRPC();
  const { timezone } = useStatusPage();
  const { data: page } = useQuery(
    trpc.statusPage.get.queryOptions({ slug: domain }),
  );
  const { data: monitors, isLoading } = useQuery(
    trpc.statusPage.getMonitors.queryOptions({ slug: domain }),
  );

  if (!page) return null;

  // Filter for public monitors only (sorting is handled server-side)
  const publicMonitors = page.monitors.filter((monitor) => monitor.public);

  return (
    <Status>
      <StatusHeader>
        <StatusTitle>{page.title}</StatusTitle>
        <StatusDescription>{page.description}</StatusDescription>
      </StatusHeader>
      <StatusContentStack gap="6">
        {publicMonitors.length > 0 ? (
          publicMonitors.map((monitor) => {
            const data =
              monitors
                ?.find((item) => item.id === monitor.id)
                ?.data?.map((item) => ({
                  ...item,
                  // TODO: create formatter
                  timestamp: new Date(item.timestamp).toLocaleString(
                    "default",
                    {
                      day: "numeric",
                      month: "short",
                      hour: "numeric",
                      minute: "numeric",
                      timeZoneName: "short",
                      timeZone: timezone,
                    },
                  ),
                })) ?? [];

            return (
              <StatusCardLink
                key={monitor.id}
                href={`./monitors/${monitor.id}`}
              >
                <StatusMonitorCard>
                  <Stack direction="row" align="center" justify="start" gap="2">
                    <StatusComponentTitle>{monitor.name}</StatusComponentTitle>
                    <StatusComponentDescription>
                      {monitor.description}
                    </StatusComponentDescription>
                  </Stack>
                  {isLoading ? (
                    <ChartAreaPercentilesSkeleton height="sm" />
                  ) : (
                    <ChartAreaPercentiles
                      height="sm"
                      data={data}
                      singleSeries
                    />
                  )}
                </StatusMonitorCard>
              </StatusCardLink>
            );
          })
        ) : (
          <StatusBlankMonitors />
        )}
      </StatusContentStack>
    </Status>
  );
}
