"use client";

import { Grid } from "@openstatus/ui/components/custom/grid";
import { Stack } from "@openstatus/ui/components/custom/stack";
import { Text } from "@openstatus/ui/components/custom/text";
import { Tabs } from "@openstatus/ui/components/ui/tabs";
import { useState } from "react";

import {
  ToolTabsContent,
  ToolTabsList,
  ToolTabsTrigger,
} from "@/components/content/tool/dialog";
import { ToolChip, ToolInput } from "@/components/content/tool/form";
import { ToolList } from "@/components/content/tool/page";

const periods = ["days", "weeks", "months", "years"] as const;

const periodsInSeconds = {
  days: 24 * 60 * 60,
  weeks: 24 * 60 * 60 * 7,
  months: 24 * 60 * 60 * 30,
  years: 24 * 60 * 60 * 365,
} satisfies Record<(typeof periods)[number], number>;

// Parse downtime string like "11h 30m 10s" or "1d 2h 30m" to seconds
function parseDowntimeToSeconds(downtime: string): number {
  if (!downtime.trim()) return 0;

  const regex = /(\d+)\s*(d|h|m|s)/g;
  let totalSeconds = 0;
  let match: RegExpExecArray | null = null;

  while ((match = regex.exec(downtime)) !== null) {
    const value = Number.parseInt(match[1], 10);
    const unit = match[2];

    switch (unit) {
      case "w":
        totalSeconds += value * 24 * 60 * 60 * 7; // weeks
        break;
      case "d":
        totalSeconds += value * 24 * 60 * 60; // days
        break;
      case "h":
        totalSeconds += value * 60 * 60; // hours
        break;
      case "m":
        totalSeconds += value * 60; // minutes
        break;
      case "s":
        totalSeconds += value; // seconds
        break;
    }
  }

  return totalSeconds;
}

// Calculate uptime percentage from downtime seconds and period
function calculateUptimePercentage(
  downtimeSeconds: number,
  periodSeconds: number,
): number {
  if (downtimeSeconds >= periodSeconds) return 0;
  const uptimeSeconds = periodSeconds - downtimeSeconds;
  return (uptimeSeconds / periodSeconds) * 100;
}

// Format seconds into human-readable format (days, hours, minutes, seconds)
function formatDuration(seconds: number): string {
  if (seconds === 0) return "0s";

  const days = Math.floor(seconds / (24 * 60 * 60));
  const hours = Math.floor((seconds % (24 * 60 * 60)) / (60 * 60));
  const minutes = Math.floor((seconds % (60 * 60)) / 60);
  const remainingSeconds = Math.floor(seconds % 60);

  const parts: string[] = [];

  if (days > 0) parts.push(`${days}d`);
  if (hours > 0) parts.push(`${hours}h`);
  if (minutes > 0) parts.push(`${minutes}m`);
  if (remainingSeconds > 0) parts.push(`${remainingSeconds}s`);

  return parts.join(" ");
}

const ninesBadges = [
  {
    label: "three nines",
    value: 99.9,
  },
  {
    label: "four nines",
    value: 99.99,
  },
  {
    label: "five nines",
    value: 99.999,
  },
  {
    label: "six nines",
    value: 99.9999,
  },
];

const durationBadges = ["1m", "5m", "1h", "1h 30m", "1d"];

export function Calculation() {
  const [uptimePercentage, setUptimePercentage] = useState(99.99);
  const [downtimeDuration, setDowntimeDuration] = useState("1h 30m");
  return (
    <Tabs defaultValue="percentage">
      <ToolTabsList>
        <ToolTabsTrigger value="percentage">Uptime Percentage</ToolTabsTrigger>
        <ToolTabsTrigger value="duration">Downtime Duration</ToolTabsTrigger>
      </ToolTabsList>
      <ToolTabsContent value="percentage" variant="stacked">
        <Grid cols={{ sm: "2" }} gap="4">
          <ToolInput
            id="uptime-percentage"
            value={uptimePercentage}
            onChange={(e) => setUptimePercentage(Number(e.target.value))}
            type="number"
            placeholder="99.99"
          />
          <Stack direction="row" gap="2" wrap>
            {ninesBadges.map((badge) => (
              <ToolChip
                key={badge.value}
                active={uptimePercentage === badge.value}
                onClick={() => setUptimePercentage(badge.value)}
              >
                {badge.label}
              </ToolChip>
            ))}
          </Stack>
        </Grid>
        <ToolList>
          {periods.map((period) => {
            const totalSeconds =
              (uptimePercentage * periodsInSeconds[period]) / 100;
            const allowedDowntimeSeconds =
              periodsInSeconds[period] - totalSeconds;
            return (
              <Text as="li" key={period}>
                <Text transform="capitalize">{period} reporting:</Text>{" "}
                <Text tone="foreground" weight="medium">
                  {formatDuration(Math.round(allowedDowntimeSeconds))}
                </Text>{" "}
                <Text>downtime</Text>
              </Text>
            );
          })}
        </ToolList>
      </ToolTabsContent>
      <ToolTabsContent value="duration" variant="stacked">
        <Grid cols={{ sm: "2" }} gap="4">
          <ToolInput
            id="duration-downtime"
            value={downtimeDuration}
            placeholder="11h 30m 10s"
            onChange={(e) => setDowntimeDuration(e.target.value)}
          />
          <Stack direction="row" gap="2" wrap>
            {durationBadges.map((badge) => (
              <ToolChip
                key={badge}
                active={downtimeDuration === badge}
                onClick={() => setDowntimeDuration(badge)}
              >
                {badge}
              </ToolChip>
            ))}
          </Stack>
        </Grid>
        <ToolList>
          {periods.map((period) => {
            const downtimeSeconds = parseDowntimeToSeconds(downtimeDuration);
            const periodSeconds = periodsInSeconds[period];
            const uptimePercentage = calculateUptimePercentage(
              downtimeSeconds,
              periodSeconds,
            );

            return (
              <Text as="li" key={period}>
                <Text transform="capitalize">{period} reporting:</Text>{" "}
                <Text tone="foreground" weight="medium">
                  {uptimePercentage.toFixed(5)}%
                </Text>{" "}
                <Text>uptime</Text>
              </Text>
            );
          })}
        </ToolList>
      </ToolTabsContent>
    </Tabs>
  );
}
