"use client";

import { CDN_LABELS } from "@openstatus/header-analysis";
import { AVAILABLE_REGIONS, regionDict } from "@openstatus/regions";
import { Grid } from "@openstatus/ui/components/custom/grid";
import { Stack } from "@openstatus/ui/components/custom/stack";
import { Text } from "@openstatus/ui/components/custom/text";
import {
  Dialog,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@openstatus/ui/components/ui/dialog";

import { useCdnChecker } from "@/app/(landing)/play/cdn-checker/client";
import {
  CACHE_STATUS_TONE,
  CACHE_STATUS_DESCRIPTION,
  formatAge,
} from "@/app/(landing)/play/cdn-checker/utils";
import {
  ToolDialogBody,
  ToolDialogContent,
} from "@/components/content/tool/dialog";
import { ToolTextButton } from "@/components/content/tool/form";
import { ToolNote } from "@/components/content/tool/page";
import {
  ToolLegendChip,
  ToolStatusSquare,
} from "@/components/content/tool/status";
import {
  ToolProviderIcon,
  ToolTable,
  ToolTableBody,
  ToolTableCaption,
  ToolTableCell,
  ToolTableHead,
  ToolTableHeader,
  ToolTableRow,
} from "@/components/content/tool/table";
import type { CdnRegionResult } from "@/lib/cdn-checker/schema";
import { regionFormatter } from "@/lib/checker/utils";

const CACHE_STATUSES = Object.keys(
  CACHE_STATUS_TONE,
) as CdnRegionResult["cacheStatus"][];

export function CacheStatusLegend() {
  return (
    <Stack direction="row" gap="2" wrap>
      {CACHE_STATUSES.map((status) => (
        <ToolLegendChip
          key={status}
          tone={CACHE_STATUS_TONE[status]}
          title={CACHE_STATUS_DESCRIPTION[status]}
        >
          {status}
        </ToolLegendChip>
      ))}
    </Stack>
  );
}

function DetailsDialog({ result }: { result: CdnRegionResult }) {
  const config = regionDict[result.region];
  const entries = [
    { label: "Edge", value: result.edgePop ?? "-" },
    { label: "Status", value: String(result.statusCode) },
    { label: "Age", value: formatAge(result.age) },
    { label: "CDN", value: result.cdn ? CDN_LABELS[result.cdn] : "-" },
    { label: "Cache Header", value: result.cacheStatusRaw },
    { label: "Cache-Control", value: result.cacheControl },
    { label: "ETag", value: result.etag },
    { label: "Edge Location", value: result.edgePopLocation },
  ].filter((entry) => entry.value);

  return (
    <Dialog>
      <DialogTrigger asChild>
        <ToolTextButton variant="muted">Details</ToolTextButton>
      </DialogTrigger>
      <ToolDialogContent>
        <DialogHeader>
          <DialogTitle>Cache Details</DialogTitle>
          <DialogDescription>
            Cache status and response headers for this region.
          </DialogDescription>
        </DialogHeader>
        <ToolDialogBody>
          <ToolTable variant="bare">
            <ToolTableBody>
              <ToolTableRow>
                <ToolTableCell>Region</ToolTableCell>
                <ToolTableCell>
                  {config.location} {config.flag}, {config.provider}{" "}
                  <ToolProviderIcon
                    provider={config.provider}
                    placement="inline"
                  />
                </ToolTableCell>
              </ToolTableRow>
              {entries.map((entry) => (
                <ToolTableRow key={entry.label}>
                  <ToolTableCell wrap="nowrap">{entry.label}</ToolTableCell>
                  <ToolTableCell wrap="break">{entry.value}</ToolTableCell>
                </ToolTableRow>
              ))}
            </ToolTableBody>
          </ToolTable>
        </ToolDialogBody>
      </ToolDialogContent>
    </Dialog>
  );
}

export function ResultsTable() {
  const { rows } = useCdnChecker();

  const successRows = rows
    .filter((row) => row.state === "success")
    .sort((a, b) => a.ttfbMs - b.ttfbMs);
  const errorRows = rows.filter((row) => row.state === "error");

  return (
    <Grid gap="2">
      {errorRows.length > 0 ? (
        <ToolNote flush>
          Unreachable:{" "}
          {errorRows
            .map((row) => regionFormatter(row.region, "short"))
            .join(", ")}
        </ToolNote>
      ) : null}
      <ToolTable>
        <ToolTableHeader>
          <ToolTableRow>
            <ToolTableHead width="icon" />
            <ToolTableHead width="icon" />
            <ToolTableHead>Region</ToolTableHead>
            <ToolTableHead align="right">Latency</ToolTableHead>
            <ToolTableHead width="icon" />
          </ToolTableRow>
        </ToolTableHeader>
        <ToolTableBody>
          {successRows.length === 0 ? (
            <ToolTableRow>
              <ToolTableCell>
                <ToolProviderIcon provider="globe" muted />
              </ToolTableCell>
              <ToolTableCell>
                <ToolStatusSquare tone="muted" />
              </ToolTableCell>
              <ToolTableCell blank />
              <ToolTableCell blank />
              <ToolTableCell blank />
            </ToolTableRow>
          ) : (
            successRows.map((row) => {
              const config = regionDict[row.region];
              return (
                <ToolTableRow key={row.region}>
                  <ToolTableCell>
                    <ToolProviderIcon provider={config.provider} />
                  </ToolTableCell>
                  <ToolTableCell>
                    <ToolStatusSquare
                      tone={CACHE_STATUS_TONE[row.cacheStatus]}
                      title={CACHE_STATUS_DESCRIPTION[row.cacheStatus]}
                    />
                  </ToolTableCell>
                  <ToolTableCell wrap="nowrap">
                    {config.flag} {config.code}{" "}
                    <Text tone="muted">{config.location}</Text>
                  </ToolTableCell>
                  <ToolTableCell align="right" tabular>
                    {Intl.NumberFormat("en-US", {
                      maximumFractionDigits: 0,
                    }).format(row.ttfbMs)}
                    ms
                  </ToolTableCell>
                  <ToolTableCell align="right">
                    <DetailsDialog result={row} />
                  </ToolTableCell>
                </ToolTableRow>
              );
            })
          )}
        </ToolTableBody>
        <ToolTableCaption>
          Results of your check ({rows.length} / {AVAILABLE_REGIONS.length}{" "}
          regions)
        </ToolTableCaption>
      </ToolTable>
    </Grid>
  );
}
