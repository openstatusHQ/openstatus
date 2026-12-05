"use client";

import type { PrivateLocation } from "@openstatus/db/src/schema";
import { formatRegionCode, getRegionInfo } from "@openstatus/regions";
import { Grid } from "@openstatus/ui/components/custom/grid";
import { Stack } from "@openstatus/ui/components/custom/stack";
import { Text } from "@openstatus/ui/components/custom/text";
import {
  HoverCard,
  HoverCardTrigger,
} from "@openstatus/ui/components/ui/hover-card";
import type { ColumnDef } from "@tanstack/react-table";
import { useState } from "react";

import { RegionLabel } from "@/components/common/monitor/region-label";
import { TableCellNumber } from "@/components/common/table-cell/number";
import { TableCellSkeleton } from "@/components/common/table-cell/skeleton";
import {
  RangePlot,
  RangePlotAxis,
  RangePlotCard,
  RangePlotCardValue,
  RangePlotEmpty,
  RangePlotGrid,
  RangePlotHitArea,
  RangePlotMarker,
  RangePlotOverflow,
  RangePlotPositionIcon,
  RangePlotRange,
  RangePlotSkeleton,
  RangePlotThreshold,
} from "@/components/content/chart/range-plot";
import { DataTableColumnHeader } from "@/components/ui/data-table/data-table-column-header";
import type { RegionMetric } from "@/data/region-metrics";

const PERCENTILES = [
  { key: "p50", at: "min" },
  { key: "p75", at: "start" },
  { key: "p90", at: "mid" },
  { key: "p95", at: "end" },
  { key: "p99", at: "max" },
] as const;

type RegionInfo = ReturnType<typeof getRegionInfo>;

function SpreadCell({
  metric,
  region,
  max,
  loading,
  degradedAfter,
}: {
  metric: RegionMetric;
  region: RegionInfo;
  max: number;
  loading: boolean;
  degradedAfter: number | null;
}) {
  const [open, setOpen] = useState(false);
  const { p50, p75, p90, p95, p99, buckets } = metric;
  const clipped = p99 > max;

  if (loading || buckets === 0) {
    return (
      <RangePlot max={max}>
        <RangePlotGrid />
        {degradedAfter != null && degradedAfter <= max ? (
          <RangePlotThreshold value={degradedAfter} />
        ) : null}
        {loading ? (
          <RangePlotSkeleton />
        ) : (
          <RangePlotEmpty>
            No checks from this region in the selected period
          </RangePlotEmpty>
        )}
      </RangePlot>
    );
  }

  return (
    // The whole cell opens the card; it anchors to the P90 tick so it sits above the markers.
    <HoverCard open={open}>
      {/* hit area bleeds over the cell padding and row border, so moving between rows never leaves a hover gap */}
      <RangePlotHitArea
        onPointerEnter={() => setOpen(true)}
        onPointerLeave={() => setOpen(false)}
      >
        <RangePlot
          max={max}
          tabIndex={0}
          role="img"
          aria-label={`${formatRegionCode(region.code)}: ${PERCENTILES.map(
            ({ key }) => `${key.toUpperCase()} ${metric[key]} ms`,
          ).join(", ")}`}
          onFocus={() => setOpen(true)}
          onBlur={() => setOpen(false)}
          onKeyDown={(event) => {
            if (event.key === "Escape") setOpen(false);
          }}
        >
          <RangePlotGrid />
          {degradedAfter != null && degradedAfter <= max ? (
            <RangePlotThreshold value={degradedAfter} />
          ) : null}
          <RangePlotRange variant="whisker" from={p50} to={p99} />
          <RangePlotRange variant="box" from={p75} to={p95} />
          {clipped ? null : <RangePlotMarker value={p99} variant="end" />}
          <HoverCardTrigger asChild>
            {/* lifted over the overflow badge, ringed so it reads on top of it */}
            <RangePlotMarker value={p90} variant="tick" lifted={clipped} />
          </HoverCardTrigger>
          <RangePlotMarker value={p50} variant="dot" />
          {clipped ? <RangePlotOverflow>P99 {p99}</RangePlotOverflow> : null}
        </RangePlot>
      </RangePlotHitArea>
      {/* same card as the uptime cell; duration-0 so moving down the rows swaps cards instead of re-animating.
          Read-only and pointer-transparent: it mirrors the hovered plot, so the pointer passes through to the rows it covers */}
      <RangePlotCard>
        <RegionLabel region={region} />
        <Grid as="ul" gap="1.5">
          {PERCENTILES.map(({ key, at }) => {
            const variant =
              degradedAfter != null && metric[key] > degradedAfter
                ? "warning"
                : "default";
            return (
              <Stack as="li" key={key} direction="row" align="center" gap="2">
                <RangePlotPositionIcon at={at} variant={variant} />
                <Text tone="muted" font="mono">
                  {key.toUpperCase()}
                </Text>
                <RangePlotCardValue>
                  <TableCellNumber
                    value={metric[key]}
                    unit="ms"
                    variant={variant}
                  />
                </RangePlotCardValue>
              </Stack>
            );
          })}
        </Grid>
      </RangePlotCard>
    </HoverCard>
  );
}

function percentileColumn(
  key: "p50" | "p90" | "p99",
  loading: boolean,
  degradedAfter: number | null,
): ColumnDef<RegionMetric> {
  return {
    id: key,
    // regions without data sort last instead of as 0 ms
    accessorFn: (row) => (row.buckets ? row[key] : undefined),
    sortUndefined: "last",
    header: ({ column }) => (
      <DataTableColumnHeader
        column={column}
        title={key.toUpperCase()}
        align="end"
      />
    ),
    cell: ({ row }) =>
      loading ? (
        <TableCellSkeleton size="sm" />
      ) : (
        <TableCellNumber
          value={row.original.buckets ? row.original[key] : undefined}
          variant={
            degradedAfter != null && row.original[key] > degradedAfter
              ? "warning"
              : "default"
          }
          unit="ms"
          empty="–"
        />
      ),
    enableHiding: false,
    meta: {
      cellClassName: "w-12 text-right",
    },
  };
}

export function getColumns({
  privateLocations,
  max,
  loading,
  degradedAfter,
  empty,
}: {
  privateLocations: PrivateLocation[];
  max: number;
  loading: boolean;
  degradedAfter: number | null;
  /** No rows: the axis would squeeze into a collapsed column. */
  empty?: boolean;
}): ColumnDef<RegionMetric>[] {
  return [
    {
      accessorKey: "region",
      header: "Region",
      cell: ({ row }) => {
        const region = getRegionInfo(row.original.region, {
          location: privateLocations.find(
            (location) => String(location.id) === row.original.region,
          )?.name,
        });
        return (
          <RegionLabel
            region={region}
            compact
            data-empty={!loading && row.original.buckets === 0}
          />
        );
      },
      enableSorting: false,
      enableHiding: false,
      meta: {
        cellClassName: "w-24 font-mono sm:w-56",
      },
    },
    {
      id: "spread",
      header: () =>
        loading || empty ? null : <RangePlotAxis max={max} unit="ms" />,
      cell: ({ row }) => (
        <SpreadCell
          metric={row.original}
          region={getRegionInfo(row.original.region, {
            location: privateLocations.find(
              (location) => String(location.id) === row.original.region,
            )?.name,
          })}
          max={max}
          loading={loading}
          degradedAfter={degradedAfter}
        />
      ),
      enableSorting: false,
      enableHiding: false,
      meta: {
        headerClassName: "px-4",
        cellClassName: "relative w-full min-w-[200px] max-w-full px-4",
      },
    },
    percentileColumn("p50", loading, degradedAfter),
    percentileColumn("p90", loading, degradedAfter),
    percentileColumn("p99", loading, degradedAfter),
  ];
}
