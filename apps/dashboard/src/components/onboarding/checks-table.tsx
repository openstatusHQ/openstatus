"use client";

import { Refresh, Warning } from "@openstatus/icons";
import { Icon } from "@openstatus/ui/components/custom/icon";
import { Stack } from "@openstatus/ui/components/custom/stack";
import { Text } from "@openstatus/ui/components/custom/text";
import { Button } from "@openstatus/ui/components/ui/button";
import { getCoreRowModel, useReactTable } from "@tanstack/react-table";
import { useState } from "react";

import { InlineCode } from "@/components/common/inline/inline-code";
import {
  OnboardingChecksError,
  OnboardingChecksScroller,
} from "@/components/content/onboarding/panels";
import { getColumns } from "@/components/data-table/response-logs/columns";
import type { ResponseLog } from "@/components/data-table/response-logs/data-table-basics";
import { Sheet } from "@/components/data-table/response-logs/data-table-sheet";
import { DataTableSkeleton } from "@/components/ui/data-table/data-table-skeleton";
import { DataTableSticky } from "@/components/ui/data-table/data-table-sticky";

// The `get` shape, so the row also satisfies the Sheet's input.
export type OnboardingChecksRow = ResponseLog;

const COLUMNS = getColumns([]);

export function OnboardingChecksTable({
  rows,
  totalRegions,
  isStreaming,
  allFailed,
  url,
  onRetry,
  embedded,
}: {
  rows: OnboardingChecksRow[];
  totalRegions: number;
  isStreaming: boolean;
  allFailed: boolean;
  url?: string;
  onRetry: () => void;
  /** Drops the table frame when a parent already draws it. */
  embedded?: boolean;
}) {
  // Track selection by row id so new rows arriving via streaming don't
  // make the Sheet point at a stale object reference.
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const table = useReactTable({
    data: rows,
    columns: COLUMNS,
    getCoreRowModel: getCoreRowModel(),
    initialState: {
      columnVisibility: { trigger: false },
    },
  });

  const selected =
    selectedId == null ? null : (rows.find((r) => r.id === selectedId) ?? null);

  if (allFailed) {
    return (
      <OnboardingChecksError>
        <Icon icon={Warning} size="5" tone="destructive" />
        <Stack gap="1">
          <Text as="p" size="sm" weight="medium" tone="foreground">
            Couldn&apos;t reach{" "}
            {url ? <InlineCode>{url}</InlineCode> : "your URL"}
          </Text>
          <Text as="p" size="xs" tone="muted">
            Common causes: the URL is internal, blocks our checkers, or has a
            typo.
          </Text>
        </Stack>
        <Button variant="outline" size="sm" onClick={onRetry}>
          <Icon icon={Refresh} size="3" />
          Retry
        </Button>
      </OnboardingChecksError>
    );
  }

  if (rows.length === 0 && isStreaming) {
    return (
      <OnboardingChecksScroller>
        <DataTableSkeleton rows={Math.min(totalRegions, 8)} />
      </OnboardingChecksScroller>
    );
  }

  const remaining = totalRegions - rows.length;

  return (
    <>
      <DataTableSticky
        table={table}
        embedded={embedded}
        onRowClick={(row) => setSelectedId(row.id ?? null)}
        footer={
          isStreaming && remaining > 0
            ? `Streaming results from ${remaining} more region${remaining === 1 ? "" : "s"}…`
            : null
        }
      />
      <Sheet
        data={selected}
        onClose={() => setSelectedId(null)}
        showCopyUrl={false}
      />
    </>
  );
}
