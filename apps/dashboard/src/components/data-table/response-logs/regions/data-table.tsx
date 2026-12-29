"use client";

import type { PrivateLocation } from "@openstatus/db/src/schema";
import { Globe } from "@openstatus/icons";
import { Text } from "@openstatus/ui/components/custom/text";
import { Button } from "@openstatus/ui/components/ui/button";
import { useMemo } from "react";

import {
  RangePlotLegend,
  RangePlotLegendItem,
  RangePlotTable,
} from "@/components/content/chart/range-plot";
import {
  EmptyStateActions,
  EmptyStateDescription,
  EmptyStateMedia,
  EmptyStateTitle,
} from "@/components/content/layout/empty-state";
import { DataTable } from "@/components/ui/data-table/data-table";
import { DataTableEmpty } from "@/components/ui/data-table/data-table-empty";
import { DataTablePaginationSimple } from "@/components/ui/data-table/data-table-pagination";
import { getRegionAxisMax } from "@/data/metrics.client";
import type { RegionMetric } from "@/data/region-metrics";

import { getColumns } from "./columns";

function RegionsLegend({ degradedAfter }: { degradedAfter?: number | null }) {
  return (
    <RangePlotLegend>
      <RangePlotLegendItem variant="dot">P50</RangePlotLegendItem>
      <RangePlotLegendItem variant="box">P75 – P95</RangePlotLegendItem>
      <RangePlotLegendItem variant="tick">P90</RangePlotLegendItem>
      <RangePlotLegendItem variant="end">P99</RangePlotLegendItem>
      {degradedAfter != null ? (
        <RangePlotLegendItem variant="warning">
          Degraded
          <Text tone="muted" font="mono" tabular>
            &gt;{degradedAfter}ms
          </Text>
        </RangePlotLegendItem>
      ) : null}
    </RangePlotLegend>
  );
}

export function RegionsDataTable({
  data,
  privateLocations,
  loading,
  degradedAfter,
  filteredOut,
  onShowAll,
}: {
  data: RegionMetric[];
  privateLocations: PrivateLocation[];
  loading: boolean;
  /** Values above it render in the warning color. */
  degradedAfter: number | null;
  /** The region filter left none of the configured regions. */
  filteredOut?: boolean;
  onShowAll?: () => void;
}) {
  const max = useMemo(() => getRegionAxisMax(data), [data]);
  // only when no region reported at all; a single dead region keeps its row
  const reported = useMemo(
    () => (!loading && data.every((row) => row.buckets === 0) ? [] : data),
    [data, loading],
  );
  const columns = useMemo(
    () =>
      getColumns({
        privateLocations,
        max,
        loading,
        degradedAfter,
        empty: reported.length === 0,
      }),
    [privateLocations, max, loading, degradedAfter, reported.length],
  );

  return (
    // A hovered or keyboard-focused row lifts: the others fade.
    <RangePlotTable>
      <DataTable
        paginationComponent={DataTablePaginationSimple}
        defaultPagination={{ pageIndex: 0, pageSize: 50 }}
        data={reported}
        columns={columns}
        defaultSorting={[{ id: "p50", desc: false }]}
        footer={<RegionsLegend degradedAfter={degradedAfter} />}
        emptyState={
          <DataTableEmpty>
            <EmptyStateMedia>
              <Globe />
            </EmptyStateMedia>
            {filteredOut ? (
              <>
                <EmptyStateTitle>
                  No regions match the selected filter
                </EmptyStateTitle>
                <EmptyStateDescription>
                  Pick a region configured on this monitor to compare latency
                  per region.
                </EmptyStateDescription>
                {onShowAll ? (
                  <EmptyStateActions>
                    <Button size="sm" variant="outline" onClick={onShowAll}>
                      Show all regions
                    </Button>
                  </EmptyStateActions>
                ) : null}
              </>
            ) : data.length === 0 ? (
              <>
                <EmptyStateTitle>No regions configured</EmptyStateTitle>
                <EmptyStateDescription>
                  Add a region or private location to the monitor to compare
                  latency per region.
                </EmptyStateDescription>
              </>
            ) : (
              <>
                <EmptyStateTitle>No checks in this period</EmptyStateTitle>
                <EmptyStateDescription>
                  None of the {data.length}{" "}
                  {data.length === 1 ? "region" : "regions"} reported. Pick a
                  longer period or wait for the next check.
                </EmptyStateDescription>
              </>
            )}
          </DataTableEmpty>
        }
      />
    </RangePlotTable>
  );
}
