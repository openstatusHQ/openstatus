"use client";

import { Trend } from "@openstatus/icons";
import {
  Status,
  StatusDescription,
  StatusHeader,
  StatusTitle,
} from "@openstatus/ui/components/blocks/status-layout";
import { useQuery } from "@tanstack/react-query";
import { useExtracted } from "next-intl";
import { useParams } from "next/navigation";
import { useQueryStates } from "nuqs";
import { useMemo } from "react";

import { ButtonBack } from "../../../../../../../components/common/button/back";
import { ButtonCopyLink } from "../../../../../../../components/common/button/copy-link";
import {
  ChartAreaPercentiles,
  ChartAreaPercentilesSkeleton,
} from "../../../../../../../components/content/chart/chart-area-percentiles";
import {
  ChartBarUptime,
  ChartBarUptimeSkeleton,
} from "../../../../../../../components/content/chart/chart-bar-uptime";
import {
  ChartLineRegions,
  ChartLineRegionsSkeleton,
} from "../../../../../../../components/content/chart/chart-line-regions";
import { PageToolbar } from "../../../../../../../components/content/layout/page-shell";
import { StatusBlankMonitors } from "../../../../../../../components/content/status/blank";
import { StatusContentStack } from "../../../../../../../components/content/status/blocks";
import {
  StatusChartContent,
  StatusChartDescription,
  StatusChartHeader,
  StatusChartTitle,
} from "../../../../../../../components/content/status/charts";
import {
  StatusMonitorTabs,
  StatusMonitorTabsContent,
  StatusMonitorTabsList,
  StatusMonitorTabsTrigger,
  StatusMonitorTabsTriggerBadge,
  StatusMonitorTabsTriggerLabel,
  StatusMonitorTabsTriggerValue,
  StatusMonitorTabsTriggerValueSkeleton,
} from "../../../../../../../components/content/status/monitor-tabs";
import { useStatusPage } from "../../../../../../../components/status-page/floating-button";
import {
  formatMillisecondsRange,
  formatNumber,
  formatPercentage,
} from "../../../../../../../lib/formatter";
import { useTRPC } from "../../../../../../../lib/trpc/client";
import { searchParamsParsers } from "./search-params";

export default function Page() {
  const t = useExtracted();
  const [{ tab }, setSearchParams] = useQueryStates(searchParamsParsers);
  const trpc = useTRPC();
  const { timezone } = useStatusPage();
  const { id, domain } = useParams<{ id: string; domain: string }>();
  const { data: page } = useQuery(
    trpc.statusPage.get.queryOptions({ slug: domain }),
  );

  const tempMonitor = useMemo(() => {
    return page?.monitors.find((monitor) => monitor.id === Number(id));
  }, [page, id]);

  if (!page) return null;

  const { data: monitor, isLoading } = useQuery(
    trpc.statusPage.getMonitor.queryOptions({ id: Number(id), slug: domain }),
  );

  const globalLatencyData = useMemo(() => {
    if (!monitor?.data.latency?.data) return [];

    return monitor.data.latency.data
      .sort((a, b) => a.timestamp - b.timestamp)
      .map((item) => ({
        ...item,
        timestamp: new Date(item.timestamp).toLocaleString("default", {
          day: "numeric",
          month: "short",
          hour: "numeric",
          minute: "numeric",
          timeZoneName: "short",
          timeZone: timezone,
        }),
      }));
  }, [monitor?.data.latency?.data, timezone]);

  const regionLatencyData = useMemo(() => {
    if (!monitor?.data.regions?.data) return [];

    const grouped = monitor.data.regions.data
      .sort((a, b) => a.timestamp - b.timestamp)
      .reduce(
        (acc, item) => {
          const timestamp = new Date(item.timestamp).toLocaleString("default", {
            day: "numeric",
            month: "short",
            hour: "numeric",
            minute: "numeric",
            timeZoneName: "short",
            timeZone: timezone,
          });

          if (!acc[timestamp]) {
            acc[timestamp] = { timestamp };
          }
          acc[timestamp][item.region] = item.p75Latency;
          return acc;
        },
        {} as Record<
          string,
          { timestamp: string; [region: string]: number | string | null }
        >,
      );

    return Object.values(grouped);
  }, [monitor?.data.regions?.data, timezone]);

  const uptimeData = useMemo(() => {
    if (!monitor?.data.uptime?.data) return [];
    return monitor.data.uptime.data
      .sort((a, b) => a.interval.getTime() - b.interval.getTime())
      .map((item) => ({
        timestamp: item.interval.toLocaleString("default", {
          day: "numeric",
          month: "short",
          hour: "numeric",
          minute: "numeric",
          timeZoneName: "short",
          timeZone: timezone,
        }),
        ...item,
      }));
  }, [monitor?.data.uptime?.data, timezone]);

  const { totalChecks, uptimePercentage, slowestRegion, p75Range } =
    useMemo(() => {
      const p75Range = globalLatencyData.reduce(
        (acc, item) => ({
          min: Math.min(acc.min, item.p75Latency),
          max: Math.max(acc.max, item.p75Latency),
        }),
        {
          min: Number.POSITIVE_INFINITY,
          max: Number.NEGATIVE_INFINITY,
        },
      );

      const uptimeStats = uptimeData.reduce(
        (acc, item) => {
          return {
            total: acc.total + item.success + item.degraded + item.error,
            success: acc.success + item.success,
            degraded: acc.degraded + item.degraded,
            error: acc.error + item.error,
          };
        },
        { total: 0, success: 0, degraded: 0, error: 0 },
      );

      const uptimePercentage =
        uptimeStats.total > 0
          ? (uptimeStats.success + uptimeStats.degraded) / uptimeStats.total
          : 0;

      const regionAverages = regionLatencyData.reduce(
        (acc, item) => {
          Object.keys(item).forEach((key) => {
            if (key !== "timestamp" && typeof item[key] === "number") {
              if (!acc[key]) {
                acc[key] = { sum: 0, count: 0 };
              }
              acc[key].sum += item[key] as number;
              acc[key].count += 1;
            }
          });
          return acc;
        },
        {} as Record<string, { sum: number; count: number }>,
      );

      const slowestRegion = Object.entries(regionAverages)
        .map(([region, stats]) => ({
          region,
          avgLatency: stats.count > 0 ? stats.sum / stats.count : 0,
        }))
        .sort((a, b) => b.avgLatency - a.avgLatency)[0];

      return {
        totalChecks: formatNumber(uptimeStats.total, {
          notation: "compact",
          compactDisplay: "short",
        }).replace("K", "k"),
        uptimePercentage:
          uptimeStats.total > 0 ? formatPercentage(uptimePercentage) : "N/A",
        slowestRegion: slowestRegion?.region || "N/A",
        p75Range:
          p75Range.min !== Number.POSITIVE_INFINITY ||
          p75Range.max !== Number.NEGATIVE_INFINITY
            ? formatMillisecondsRange(p75Range.min, p75Range.max)
            : "N/A",
      };
    }, [uptimeData, regionLatencyData, globalLatencyData]);

  if (!isLoading && !monitor) {
    return (
      <StatusBlankMonitors
        title={t("Monitor not found")}
        description={t("The monitor you are looking for does not exist.")}
      />
    );
  }

  return (
    <Status>
      <StatusHeader>
        <StatusTitle>{tempMonitor?.name}</StatusTitle>
        <StatusDescription>{tempMonitor?.description}</StatusDescription>
      </StatusHeader>
      <StatusContentStack gap="6">
        <PageToolbar>
          <ButtonBack href="./" />
          <ButtonCopyLink />
        </PageToolbar>
        <StatusMonitorTabs
          defaultValue={tab}
          onValueChange={(value) =>
            setSearchParams({ tab: value as "global" | "region" | "uptime" })
          }
        >
          <StatusMonitorTabsList cols="3">
            <StatusMonitorTabsTrigger value="global">
              <StatusMonitorTabsTriggerLabel>
                {t("Global Latency")}
              </StatusMonitorTabsTriggerLabel>
              {isLoading ? (
                <StatusMonitorTabsTriggerValueSkeleton />
              ) : (
                <StatusMonitorTabsTriggerValue>
                  {p75Range}{" "}
                  <StatusMonitorTabsTriggerBadge>
                    p75
                  </StatusMonitorTabsTriggerBadge>
                </StatusMonitorTabsTriggerValue>
              )}
            </StatusMonitorTabsTrigger>
            <StatusMonitorTabsTrigger value="region">
              <StatusMonitorTabsTriggerLabel>
                {t("Region Latency")}
              </StatusMonitorTabsTriggerLabel>
              {isLoading ? (
                <StatusMonitorTabsTriggerValueSkeleton />
              ) : (
                <StatusMonitorTabsTriggerValue>
                  {(tempMonitor?.regions.length ?? 0) +
                    (tempMonitor?.privateLocationCount ?? 0)}{" "}
                  {t("regions")}{" "}
                  <StatusMonitorTabsTriggerBadge mono>
                    {slowestRegion} <Trend />
                  </StatusMonitorTabsTriggerBadge>
                </StatusMonitorTabsTriggerValue>
              )}
            </StatusMonitorTabsTrigger>
            <StatusMonitorTabsTrigger value="uptime">
              <StatusMonitorTabsTriggerLabel>
                {t("Uptime")}
              </StatusMonitorTabsTriggerLabel>
              {isLoading ? (
                <StatusMonitorTabsTriggerValueSkeleton />
              ) : (
                <StatusMonitorTabsTriggerValue>
                  {uptimePercentage}{" "}
                  <StatusMonitorTabsTriggerBadge>
                    {totalChecks} {t("checks")}
                  </StatusMonitorTabsTriggerBadge>
                </StatusMonitorTabsTriggerValue>
              )}
            </StatusMonitorTabsTrigger>
          </StatusMonitorTabsList>
          <StatusMonitorTabsContent value="global">
            <StatusChartContent>
              <StatusChartHeader>
                <StatusChartTitle>{t("Global Latency")}</StatusChartTitle>
                <StatusChartDescription>
                  {t(
                    "The aggregated latency from all active regions based on different quantiles.",
                  )}
                </StatusChartDescription>
              </StatusChartHeader>
              {isLoading ? (
                <ChartAreaPercentilesSkeleton height="lg" />
              ) : (
                <ChartAreaPercentiles
                  height="lg"
                  legendVerticalAlign="top"
                  xAxisHide={false}
                  data={globalLatencyData}
                  yAxisDomain={[0, "dataMax"]}
                />
              )}
            </StatusChartContent>
          </StatusMonitorTabsContent>
          <StatusMonitorTabsContent value="region">
            <StatusChartContent>
              <StatusChartHeader>
                <StatusChartTitle>{t("Latency by Region")}</StatusChartTitle>
                <StatusChartDescription>
                  {t(
                    "Region latency per p75 quantile, sorted by slowest region. Compare up to 6 regions.",
                  )}
                </StatusChartDescription>
              </StatusChartHeader>
              {isLoading ? (
                <ChartLineRegionsSkeleton height="lg" />
              ) : (
                <ChartLineRegions
                  height="lg"
                  data={regionLatencyData}
                  defaultRegions={tempMonitor?.regions}
                />
              )}
            </StatusChartContent>
          </StatusMonitorTabsContent>
          <StatusMonitorTabsContent value="uptime">
            <StatusChartContent>
              <StatusChartHeader>
                <StatusChartTitle>{t("Total Uptime")}</StatusChartTitle>
                <StatusChartDescription>
                  {t("Main values of uptime and availability, transparent.")}
                </StatusChartDescription>
              </StatusChartHeader>
              {isLoading ? (
                <ChartBarUptimeSkeleton height="lg" />
              ) : (
                <ChartBarUptime height="lg" data={uptimeData} />
              )}
            </StatusChartContent>
          </StatusMonitorTabsContent>
        </StatusMonitorTabs>
      </StatusContentStack>
    </Status>
  );
}
