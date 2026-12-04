"use client";

import {
  StatusComponent,
  StatusComponentBody,
  StatusComponentDescription,
  StatusComponentFooter,
  StatusComponentHeader,
  StatusComponentHeaderLeft,
  StatusComponentHeaderRight,
  StatusComponentIcon,
  StatusComponentLatency,
  StatusComponentStatus,
  StatusComponentTitle,
  StatusComponentUptime,
  StatusComponentUptimeSkeleton,
} from "@openstatus/ui/components/blocks/status-component";
import {
  Status,
  StatusContent,
  StatusDescription,
  StatusHeader,
  StatusTitle,
} from "@openstatus/ui/components/blocks/status-layout";
import { Stack } from "@openstatus/ui/components/custom/stack";
import { Text } from "@openstatus/ui/components/custom/text";
import { Separator } from "@openstatus/ui/components/ui/separator";
import { skipToken, useQuery } from "@tanstack/react-query";
import { useExtracted } from "next-intl";
import { notFound, useParams } from "next/navigation";
import { useMemo } from "react";

import { Link } from "@/components/common/link";
import { EmbedHidden } from "@/components/content/layout/embed-shell";
import {
  StatusBannerTabsEdgeTrigger,
  StatusContentStack,
  StatusLatencyLabel,
  StatusLatencyLink,
  StatusLatencySkeleton,
} from "@/components/content/status/blocks";
import { StatusComponentGroup } from "@/components/content/status/component-group";
import { StatusBlocksProvider } from "@/components/i18n/status-blocks-provider";
import { useStatusPage } from "@/components/status-page/floating-button";
import {
  StatusBanner,
  StatusBannerContainer,
  StatusBannerContent,
  StatusBannerTabs,
  StatusBannerTabsContent,
  StatusBannerTabsList,
} from "@/components/status-page/status-banner";
import {
  StatusBar,
  StatusBarSkeleton,
} from "@/components/status-page/status-bar";
import {
  StatusEventAffected,
  StatusEventAffectedBadge,
  StatusEventTimelineMaintenance,
  StatusEventTimelineReportUpdate,
} from "@/components/status-page/status-events";
import { StatusFeed } from "@/components/status-page/status-feed";
import { latencyByMonitorId } from "@/data/metrics.client";
import { useEmbed } from "@/hooks/use-embed";
import { usePathnamePrefix } from "@/hooks/use-pathname-prefix";
import { updatesWithImpactChanges } from "@/lib/report-impacts";
import { useTRPC } from "@/lib/trpc/client";

export function Client() {
  const prefix = usePathnamePrefix();
  const { domain } = useParams<{ domain: string }>();
  const { cardType, barType, showUptime, numberOfDays } = useStatusPage();
  const embed = useEmbed();
  const trpc = useTRPC();
  const t = useExtracted();

  // NOTE: we cannot use `cardType` and `barType` here because of queryKey changes
  // It wouldn't match the server prefetch keys and we would have to refetch the page here
  const {
    data: pageInitial,
    error,
    isLoading: isPageLoading,
  } = useQuery({
    ...trpc.statusPage.get.queryOptions({
      slug: domain,
    }),
    enabled: !!domain,
  });

  // Handle case where page doesn't exist or query fails
  if (!isPageLoading && (error || !pageInitial)) {
    notFound();
  }

  const componentsVisible =
    !embed.mode || embed.sections.includes("components");
  const bannerVisible = !embed.mode || embed.sections.includes("banner");

  const hasCustomConfig = pageInitial?.configuration
    ? pageInitial.configuration.type !== barType ||
      pageInitial.configuration.value !== cardType
    : false;

  // NOTE: instead, we use the `enabled` flag to only fetch the page if the configuration differs.
  const { data: pageWithCustomConfiguration } = useQuery({
    ...trpc.statusPage.get.queryOptions({
      slug: domain,
      cardType,
      barType,
    }),
    enabled:
      !!domain && hasCustomConfig && (componentsVisible || bannerVisible),
  });

  // NOTE: we can prefetch that to avoid loading state
  // NOTE: using skipToken instead of enabled:false to prevent tRPC from including this in a batch request with undefined input
  const { data: uptimeData, isLoading } = useQuery(
    trpc.statusPage.getUptime.queryOptions(
      componentsVisible && pageInitial && pageInitial.pageComponents.length > 0
        ? {
            slug: domain,
            pageComponentIds: pageInitial.pageComponents.map((c) =>
              c.id.toString(),
            ),
            cardType,
            barType,
            days: numberOfDays,
          }
        : skipToken,
    ),
  );

  // Non-blocking latency read for the per-monitor "p75 ms" tracker chip. Reuses
  // the public monitors query (already registers the multi-latency pipe) so the
  // tracker rows never wait on it — the chip fills in once resolved.
  const { data: monitorsLatency, isFetching: isLatencyFetching } = useQuery(
    trpc.statusPage.getMonitors.queryOptions(
      componentsVisible && pageInitial && pageInitial.pageComponents.length > 0
        ? { slug: domain }
        : skipToken,
    ),
  );
  const latencyMap = useMemo(
    () => latencyByMonitorId(monitorsLatency, "p75"),
    [monitorsLatency],
  );
  const latencyPending = !monitorsLatency && isLatencyFetching;

  // Only public monitors get a chip: private monitors aren't in `getMonitors`
  // (value never arrives) and static components have no monitor.
  const buildLatency = (
    row: NonNullable<typeof uptimeData>[number] | undefined,
  ) => {
    if (!row?.public || !row.monitor) return undefined;
    const monitorId = row.monitor.id.toString();
    return {
      label: t("last day"),
      isLoading: latencyPending,
      value: latencyMap.get(monitorId),
      href: `${prefix ? `/${prefix}` : ""}/monitors/${monitorId}`,
    };
  };

  // REMINDER: if we are using the custom configuration, we need to use the pageWithCustomConfiguration
  const page = pageWithCustomConfiguration ?? pageInitial;

  // NOTE: we need to filter out the incidents as we don't want to show all of them in the banner - a single one is enough
  // REMINDER: we could move that to the server - but we might wanna have the info of all openEvents actually
  const events = useMemo(() => {
    let hasIncident = false;
    return (
      page?.openEvents.filter((e) => {
        if (e.type !== "incident") return true;
        if (hasIncident) return false;
        hasIncident = true;
        return true;
      }) ?? []
    );
  }, [page]);

  if (!page) return null;

  return (
    <Stack gap="6">
      <Status variant={page.status}>
        <EmbedHidden when="title">
          <StatusHeader>
            <StatusTitle>{page.title}</StatusTitle>
            <StatusDescription>{page.description}</StatusDescription>
            {page.sla ? (
              <StatusDescription>
                {t("SLA {target}% · this month {value}%", {
                  target: String(page.sla.target / 1000),
                  value: String(page.sla.percentage),
                })}
              </StatusDescription>
            ) : null}
          </StatusHeader>
        </EmbedHidden>
        {events.length > 0 ? (
          <EmbedHidden when="banner">
            <StatusContent>
              {/* key remounts the tabs: defaultValue only applies on mount */}
              <StatusBannerTabs
                key={events.map((e) => `${e.type}-${e.id}`).join()}
                defaultValue={`${events[0].type}-${events[0].id}`}
              >
                <StatusBannerTabsList>
                  {events.map((e, i) => {
                    return (
                      <StatusBannerTabsEdgeTrigger
                        value={`${e.type}-${e.id}`}
                        status={e.status}
                        key={`${e.type}-${e.id}`}
                        first={i === 0}
                        last={i === events.length - 1}
                      >
                        {e.name}
                      </StatusBannerTabsEdgeTrigger>
                    );
                  })}
                </StatusBannerTabsList>
                {events.map((e) => {
                  if (e.type === "report") {
                    const report = page.statusReports.find(
                      (report) => report.id === e.id,
                    );
                    if (!report) return null;
                    const lastUpdate = report.statusReportUpdates.sort(
                      (a, b) => b.date.getTime() - a.date.getTime(),
                    )[0];
                    if (!lastUpdate) return null;
                    return (
                      <StatusBannerTabsContent
                        value={`${e.type}-${e.id}`}
                        key={`${e.type}-${e.id}`}
                      >
                        <Link
                          variant="unstyled"
                          href={`${prefix ? `/${prefix}` : ""}/events/report/${report.id}`}
                          rounded="lg"
                        >
                          <StatusBannerContainer status={e.status}>
                            <StatusBannerContent>
                              <StatusEventTimelineReportUpdate
                                report={lastUpdate}
                                withDot={false}
                                isLast={true}
                                withSeparator={false}
                              />
                              {report.statusReportsToPageComponents.length >
                              0 ? (
                                <StatusEventAffected>
                                  {report.statusReportsToPageComponents.map(
                                    (affected) => (
                                      <StatusEventAffectedBadge
                                        key={affected.pageComponent.id}
                                      >
                                        {affected.pageComponent.name}
                                      </StatusEventAffectedBadge>
                                    ),
                                  )}
                                </StatusEventAffected>
                              ) : null}
                            </StatusBannerContent>
                          </StatusBannerContainer>
                        </Link>
                      </StatusBannerTabsContent>
                    );
                  }
                  if (e.type === "maintenance") {
                    const maintenance = page.maintenances.find(
                      (maintenance) => maintenance.id === e.id,
                    );
                    if (!maintenance) return null;
                    // banner shows only the newest update; the block renders a
                    // single update as the body under the title
                    const lastUpdate = [
                      ...(maintenance.maintenanceUpdates ?? []),
                    ].sort(
                      (a, b) =>
                        b.date.getTime() - a.date.getTime() || b.id - a.id,
                    )[0];
                    return (
                      <StatusBannerTabsContent
                        value={`${e.type}-${e.id}`}
                        key={e.id}
                      >
                        <Link
                          variant="unstyled"
                          href={`${prefix ? `/${prefix}` : ""}/events/maintenance/${maintenance.id}`}
                          rounded="lg"
                        >
                          <StatusBannerContainer status={e.status}>
                            <StatusBannerContent>
                              <StatusEventTimelineMaintenance
                                maintenance={{
                                  ...maintenance,
                                  maintenanceUpdates: lastUpdate
                                    ? [lastUpdate]
                                    : [],
                                }}
                                withDot={false}
                              />
                              {maintenance.maintenancesToPageComponents.length >
                              0 ? (
                                <StatusEventAffected>
                                  {maintenance.maintenancesToPageComponents.map(
                                    (affected) => (
                                      <StatusEventAffectedBadge
                                        key={affected.pageComponent.id}
                                      >
                                        {affected.pageComponent.name}
                                      </StatusEventAffectedBadge>
                                    ),
                                  )}
                                </StatusEventAffected>
                              ) : null}
                            </StatusBannerContent>
                          </StatusBannerContainer>
                        </Link>
                      </StatusBannerTabsContent>
                    );
                  }
                  if (e.type === "incident") {
                    return (
                      <StatusBannerTabsContent
                        value={`${e.type}-${e.id}`}
                        key={e.id}
                      >
                        <StatusBanner status={e.status} />
                      </StatusBannerTabsContent>
                    );
                  }
                  return null;
                })}
              </StatusBannerTabs>
            </StatusContent>
          </EmbedHidden>
        ) : (
          <EmbedHidden when="banner">
            <StatusBanner status={page.status} />
          </EmbedHidden>
        )}
        {/* NOTE: check what gap feels right */}
        {page.trackers.length > 0 ? (
          <EmbedHidden when="components">
            <StatusContentStack gap="5">
              {page.trackers.map((tracker) => {
                if (tracker.type === "component") {
                  const component = tracker.component;
                  const uptimeRow = uptimeData?.find(
                    (u) => u.pageComponentId === component.id,
                  );
                  const { data, uptime, timeZone } = uptimeRow ?? {};

                  return (
                    <ComponentCard
                      key={`component-${component.id}`}
                      name={component.name}
                      description={component.description}
                      status={component.status}
                      data={data}
                      uptime={uptime}
                      timeZone={timeZone}
                      showUptime={showUptime}
                      isLoading={isLoading}
                      latency={buildLatency(uptimeRow)}
                    />
                  );
                }

                return (
                  <StatusComponentGroup
                    key={`group-${tracker.groupId}`}
                    title={tracker.groupName}
                    status={tracker.status}
                    defaultOpen={tracker.defaultOpen}
                  >
                    {tracker.components.map((component) => {
                      const uptimeRow = uptimeData?.find(
                        (u) => u.pageComponentId === component.id,
                      );
                      const { data, uptime, timeZone } = uptimeRow ?? {};

                      return (
                        <ComponentCard
                          key={`component-${component.id}`}
                          name={component.name}
                          description={component.description}
                          status={component.status}
                          data={data}
                          uptime={uptime}
                          timeZone={timeZone}
                          showUptime={showUptime}
                          isLoading={isLoading}
                          latency={buildLatency(uptimeRow)}
                        />
                      );
                    })}
                  </StatusComponentGroup>
                );
              })}
            </StatusContentStack>
          </EmbedHidden>
        ) : null}
        <EmbedHidden when={["components", "feed"]}>
          <Separator />
        </EmbedHidden>
        <EmbedHidden when="feed">
          <StatusContent>
            <StatusFeed
              statusReports={page.statusReports
                .filter(
                  (report) =>
                    report.statusReportUpdates.length > 0 &&
                    page.lastEvents.some(
                      (event) =>
                        event.id === report.id && event.type === "report",
                    ),
                )
                .map((report) => ({
                  ...report,
                  affected: report.statusReportsToPageComponents.map(
                    (component) => component.pageComponent.name,
                  ),
                  updates: updatesWithImpactChanges(report),
                }))}
              maintenances={page.maintenances
                .filter((maintenance) =>
                  page.lastEvents.some(
                    (event) =>
                      event.id === maintenance.id &&
                      event.type === "maintenance",
                  ),
                )
                .map((maintenance) => ({
                  ...maintenance,
                  affected: maintenance.maintenancesToPageComponents.map(
                    (component) => component.pageComponent.name,
                  ),
                }))}
            />
          </StatusContent>
        </EmbedHidden>
      </Status>
    </Stack>
  );
}

type ComponentCardData = NonNullable<Parameters<typeof StatusBar>[0]["data"]>;

function ComponentCard({
  name,
  description,
  status,
  data,
  uptime,
  timeZone,
  showUptime,
  isLoading,
  latency,
}: {
  name: string;
  description?: string | null;
  status: "success" | "degraded" | "error" | "info";
  data?: ComponentCardData;
  uptime?: string;
  /** The zone the bars' days are grouped in. */
  timeZone?: string;
  showUptime?: boolean;
  isLoading?: boolean;
  latency?: { label: string; isLoading: boolean; value?: string; href: string };
}) {
  return (
    <StatusComponent variant={status}>
      <StatusComponentHeader>
        <StatusComponentHeaderLeft>
          <StatusComponentTitle>{name}</StatusComponentTitle>
          <StatusComponentDescription>{description}</StatusComponentDescription>
          {latency ? (
            latency.value ? (
              <StatusLatencyLink href={latency.href}>
                <StatusComponentLatency>
                  <StatusLatencyLabel>{latency.label}</StatusLatencyLabel>
                  <Text tone="foreground">{latency.value}</Text>
                  <Text>p75</Text>
                </StatusComponentLatency>
              </StatusLatencyLink>
            ) : latency.isLoading ? (
              <StatusLatencySkeleton />
            ) : null
          ) : null}
        </StatusComponentHeaderLeft>
        <StatusComponentHeaderRight>
          {showUptime ? (
            <>
              {isLoading ? (
                <StatusComponentUptimeSkeleton />
              ) : (
                <StatusComponentUptime>{uptime}</StatusComponentUptime>
              )}
              <StatusComponentIcon />
            </>
          ) : (
            <StatusComponentStatus />
          )}
        </StatusComponentHeaderRight>
      </StatusComponentHeader>
      <StatusBlocksProvider timezone={timeZone}>
        <StatusComponentBody>
          {isLoading ? <StatusBarSkeleton /> : <StatusBar data={data ?? []} />}
          <StatusComponentFooter data={data ?? []} isLoading={isLoading} />
        </StatusComponentBody>
      </StatusBlocksProvider>
    </StatusComponent>
  );
}
