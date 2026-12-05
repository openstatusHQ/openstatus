"use client";

import { type Region, regionDict } from "@openstatus/regions";
import { Stack } from "@openstatus/ui/components/custom/stack";
import { Text } from "@openstatus/ui/components/custom/text";
import {
  Dialog,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@openstatus/ui/components/ui/dialog";
import { Tabs } from "@openstatus/ui/components/ui/tabs";
import { useState } from "react";

import { handleExportCSV } from "@/app/(landing)/play/checker/utils";
import { Code, CodeBlock } from "@/components/common/code";
import {
  ToolDialogBody,
  ToolDialogContent,
  ToolTabsContent,
  ToolTabsList,
  ToolTabsTrigger,
} from "@/components/content/tool/dialog";
import { ToolButton, ToolInput } from "@/components/content/tool/form";
import type { ToolTone } from "@/components/content/tool/status";
import {
  ToolProviderIcon,
  ToolTable,
  ToolTableBody,
  ToolTableCaption,
  ToolTableCell,
  ToolTableHead,
  ToolTableHeader,
  ToolTableRow,
  ToolTableSort,
} from "@/components/content/tool/table";
import {
  type CachedRegionChecker,
  getTimingPhases,
  regionFormatter,
  timestampFormatter,
} from "@/lib/checker/utils";

import { Chart } from "./chart";

const views = ["table", "chart"] as const;
type View = (typeof views)[number];

const STATUS_CODES = {
  "1": "muted",
  "2": "success",
  "3": "info",
  "4": "warning",
  "5": "destructive",
} satisfies Record<string, ToolTone>;

interface ResultsProps {
  data: CachedRegionChecker;
}

export function Results({ data }: ResultsProps) {
  const [view, setView] = useState<View>("table");
  const [input, setInput] = useState("");
  const [sort, setSort] = useState<{
    value: "latency" | "status" | "region";
    desc: boolean;
  }>({ value: "latency", desc: true });

  // Filter successful checks and calculate timing phases
  const checks = data.checks
    .filter((check) => check.state === "success" && check.timing)
    .map((check) => {
      const timing = getTimingPhases(check.timing);
      return {
        ...check,
        timingPhases: timing,
      };
    });

  const sorted = checks.sort((a, b) => {
    if (sort.value === "status") {
      return sort.desc ? b.status - a.status : a.status - b.status;
    }
    if (sort.value === "latency") {
      return sort.desc ? b.latency - a.latency : a.latency - b.latency;
    }
    return sort.desc
      ? b.region.localeCompare(a.region)
      : a.region.localeCompare(b.region);
  });

  const filteredAndSorted = sorted.filter((check) => {
    const regionInfo = regionDict[check.region as Region];
    if (!regionInfo) return false;
    return [
      regionInfo.code,
      regionInfo.location,
      regionInfo.flag,
      regionInfo.continent,
      regionInfo.provider,
    ].some((value) => value?.toLowerCase().includes(input.toLowerCase()));
  });

  return (
    <Tabs value={view} onValueChange={(value) => setView(value as View)}>
      <ToolTabsList>
        {views.map((value) => (
          <ToolTabsTrigger key={value} value={value} size="base" capitalize>
            {value}
          </ToolTabsTrigger>
        ))}
      </ToolTabsList>
      <ToolTabsContent value="table">
        <Stack direction={{ base: "column", sm: "row" }} gap="2">
          <ToolInput
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Search by region, flag, location code, cloud provider or continent"
            grow
          />
          <ToolButton
            variant="outline"
            onClick={() => handleExportCSV(checks, data.url)}
          >
            Export to CSV
          </ToolButton>
        </Stack>
        <ToolTable>
          <ToolTableHeader>
            <ToolTableRow>
              <ToolTableHead width="icon" />
              <ToolTableHead>Region</ToolTableHead>
              <ToolTableHead>Status</ToolTableHead>
              <ToolTableHead>DNS</ToolTableHead>
              <ToolTableHead>Connect</ToolTableHead>
              <ToolTableHead>TLS</ToolTableHead>
              <ToolTableHead>TTFB</ToolTableHead>
              <ToolTableHead flush align="right">
                <ToolTableSort
                  onClick={() =>
                    setSort({ value: "latency", desc: !sort.desc })
                  }
                  direction={
                    sort.value === "latency"
                      ? sort.desc
                        ? "desc"
                        : "asc"
                      : undefined
                  }
                >
                  Latency
                </ToolTableSort>
              </ToolTableHead>
            </ToolTableRow>
          </ToolTableHeader>
          <ToolTableBody>
            {filteredAndSorted.length === 0 ? (
              <ToolTableRow>
                <ToolTableCell colSpan={8} variant="empty">
                  No data available
                </ToolTableCell>
              </ToolTableRow>
            ) : (
              filteredAndSorted.map((check) => {
                const regionInfo = regionDict[check.region as Region];
                if (!regionInfo) return null;

                const { dns, connection, tls, ttfb } = check.timingPhases;

                return (
                  <InfoDialog key={check.region} check={check}>
                    <ToolTableRow interactive>
                      <ToolTableCell>
                        <ToolProviderIcon provider={regionInfo.provider} />
                      </ToolTableCell>
                      <ToolTableCell>
                        {regionInfo.flag} {regionInfo.code}{" "}
                        <Text tone="muted">{regionInfo.location}</Text>
                      </ToolTableCell>
                      <ToolTableCell tone={statusTone(check.status)}>
                        {check.status}
                      </ToolTableCell>
                      <ToolTableCell>{formatMs(dns)}</ToolTableCell>
                      <ToolTableCell>{formatMs(connection)}</ToolTableCell>
                      <ToolTableCell>{formatMs(tls)}</ToolTableCell>
                      <ToolTableCell>{formatMs(ttfb)}</ToolTableCell>
                      <ToolTableCell align="right">
                        {formatMs(check.latency)}
                      </ToolTableCell>
                    </ToolTableRow>
                  </InfoDialog>
                );
              })
            )}
          </ToolTableBody>
          <ToolTableCaption>
            Results of your check ({filteredAndSorted.length} / {checks.length}{" "}
            regions)
          </ToolTableCaption>
        </ToolTable>
      </ToolTabsContent>
      <ToolTabsContent value="chart">
        <Chart
          checks={checks}
          desc={sort.desc}
          onToggleSort={() => setSort({ ...sort, desc: !sort.desc })}
        />
      </ToolTabsContent>
    </Tabs>
  );
}

function statusTone(status: number) {
  return STATUS_CODES[status.toString()[0] as keyof typeof STATUS_CODES];
}

function formatMs(value: number) {
  return `${Intl.NumberFormat("en-US", { maximumFractionDigits: 0 }).format(value)}ms`;
}

function InfoDialog({
  check,
  children,
}: {
  check: CachedRegionChecker["checks"][number];
  children: React.ReactNode;
}) {
  const headers = check.headers || {};
  const regionInfo = regionDict[check.region];
  return (
    <Dialog>
      <DialogTrigger asChild>{children}</DialogTrigger>
      <ToolDialogContent>
        <DialogHeader>
          <DialogTitle>Response Details</DialogTitle>
          <DialogDescription>
            Basic information like header and latency about the response.
          </DialogDescription>
        </DialogHeader>
        <ToolDialogBody>
          <ToolTable variant="bare">
            <ToolTableBody>
              <ToolTableRow>
                <ToolTableCell>Region</ToolTableCell>
                <ToolTableCell>
                  {regionFormatter(check.region, "long")}, {regionInfo.provider}{" "}
                  <ToolProviderIcon
                    provider={regionInfo.provider}
                    placement="inline"
                  />
                </ToolTableCell>
              </ToolTableRow>
              <ToolTableRow>
                <ToolTableCell>Timestamp</ToolTableCell>
                <ToolTableCell>
                  {timestampFormatter(check.timestamp)}
                </ToolTableCell>
              </ToolTableRow>
              <ToolTableRow>
                <ToolTableCell>Status</ToolTableCell>
                <ToolTableCell tone={statusTone(check.status)}>
                  {check.status}
                </ToolTableCell>
              </ToolTableRow>
              <ToolTableRow>
                <ToolTableCell>Latency</ToolTableCell>
                <ToolTableCell>{formatMs(check.latency)}</ToolTableCell>
              </ToolTableRow>
            </ToolTableBody>
          </ToolTable>
          <Tabs defaultValue="raw">
            <ToolTabsList>
              <ToolTabsTrigger value="raw">Raw</ToolTabsTrigger>
              <ToolTabsTrigger value="table">Table</ToolTabsTrigger>
            </ToolTabsList>
            <ToolTabsContent value="table" variant="scroll">
              <ToolTable variant="inset">
                <ToolTableHeader>
                  <ToolTableRow>
                    <ToolTableHead wrap="nowrap">Header</ToolTableHead>
                    <ToolTableHead wrap="break">Value</ToolTableHead>
                  </ToolTableRow>
                </ToolTableHeader>
                <ToolTableBody>
                  {Object.entries(headers).map(([key, value]) => (
                    <ToolTableRow key={key}>
                      <ToolTableCell weight="medium" wrap="nowrap">
                        {key}
                      </ToolTableCell>
                      <ToolTableCell constrained wrap="break">
                        {value}
                      </ToolTableCell>
                    </ToolTableRow>
                  ))}
                </ToolTableBody>
              </ToolTable>
            </ToolTabsContent>
            <ToolTabsContent value="raw" variant="scroll">
              <CodeBlock>
                {Object.entries(headers).map(([key, value]) => (
                  <Code key={key} block>
                    {key}: {value}
                  </Code>
                ))}
              </CodeBlock>
            </ToolTabsContent>
          </Tabs>
        </ToolDialogBody>
      </ToolDialogContent>
    </Dialog>
  );
}
