"use client";

import { REPORT_WINDOW_MINUTES } from "@openstatus/api/src/router/effective-status";
import { Stack } from "@openstatus/ui/components/custom/stack";
import { Text } from "@openstatus/ui/components/custom/text";
import {
  type ChartConfig,
  ChartTooltip,
  ChartTooltipContent,
} from "@openstatus/ui/components/ui/chart";
import { useQuery } from "@tanstack/react-query";
import { Bar, BarChart, XAxis } from "recharts";

import { StatusSection } from "@/components/content/status/directory";
import {
  StatusChip,
  StatusChipList,
  StatusNotice,
  StatusReportsChart,
} from "@/components/content/status/service";
import { useTRPC } from "@/lib/trpc/client";

const chartConfig = {
  total: { label: "Reports", color: "var(--color-warning)" },
} satisfies ChartConfig;

function countries(n: number): string {
  if (n <= 0) return "";
  return ` from ${n} ${n === 1 ? "country" : "countries"}`;
}

function buildSeries(
  daily: { day: string; total: number }[],
  days: number,
): { day: string; total: number }[] {
  const byDay = new Map(daily.map((d) => [d.day.slice(0, 10), d.total]));
  const today = new Date();
  today.setUTCHours(0, 0, 0, 0);
  return Array.from({ length: days }, (_, i) => {
    const d = new Date(today);
    d.setUTCDate(d.getUTCDate() - (days - 1 - i));
    const key = d.toISOString().slice(0, 10);
    return { day: key, total: byDay.get(key) ?? 0 };
  });
}

export function UserReports({
  slug,
  serviceName,
  days,
}: {
  slug: string;
  serviceName: string;
  days: number;
}) {
  const trpc = useTRPC();
  const { data } = useQuery(
    trpc.externalService.reports.queryOptions({ slug, days }),
  );
  if (!data) return null;
  const { window: win, windowOk, threshold, daily, topCountries } = data;

  const series = buildSeries(daily, days);
  const hasDaily = daily.some((d) => d.total > 0);

  if (win.reporters === 0 && !hasDaily) return null;

  const active = win.reporters >= threshold;

  return (
    <StatusSection
      id="reports"
      title="User reports"
      aside={`Last ${days} days`}
    >
      <Stack gap="3">
        {!windowOk ? null : active ? (
          <StatusNotice>
            Users are reporting problems with {serviceName}: {win.reporters} in
            the last {REPORT_WINDOW_MINUTES} minutes{countries(win.countries)}.
          </StatusNotice>
        ) : (
          <Text as="p" tone="muted" size="sm">
            {win.reporters} user {win.reporters === 1 ? "report" : "reports"} in
            the last {REPORT_WINDOW_MINUTES} minutes{countries(win.countries)}.
          </Text>
        )}

        {hasDaily ? (
          <StatusReportsChart config={chartConfig}>
            <BarChart
              accessibilityLayer
              data={series}
              barCategoryGap={1}
              margin={{ top: 1, right: 0, bottom: 0, left: 0 }}
            >
              <ChartTooltip
                cursor={false}
                content={
                  <ChartTooltipContent
                    indicator="line"
                    labelFormatter={(_, payload) => {
                      const day = payload?.[0]?.payload?.day;
                      return day
                        ? new Date(day).toLocaleDateString(undefined, {
                            timeZone: "UTC",
                            day: "numeric",
                            month: "short",
                            year: "numeric",
                          })
                        : "";
                    }}
                  />
                }
              />
              <Bar
                dataKey="total"
                fill="var(--color-total)"
                fillOpacity={0.7}
                minPointSize={(value) => ((value ?? 0) > 0 ? 2 : 1)}
              />
              <XAxis dataKey="day" hide />
            </BarChart>
          </StatusReportsChart>
        ) : null}

        {topCountries.length > 0 ? (
          <StatusChipList>
            {topCountries.map((c) => (
              <StatusChip key={c.country}>
                {c.country} · {c.total}
              </StatusChip>
            ))}
          </StatusChipList>
        ) : null}
      </Stack>
    </StatusSection>
  );
}
