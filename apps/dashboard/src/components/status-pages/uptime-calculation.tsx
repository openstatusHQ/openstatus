"use client";

import { impactUptimeWeight } from "@openstatus/db/src/schema/page_components/constants";
import { Grid } from "@openstatus/ui/components/custom/grid";
import { Text } from "@openstatus/ui/components/custom/text";
import { TableBody, TableHeader } from "@openstatus/ui/components/ui/table";
import { TabsList, TabsTrigger } from "@openstatus/ui/components/ui/tabs";
import type React from "react";

import { Link } from "@/components/common/link/link";
import {
  UptimeMatrix,
  UptimeMatrixCell,
  UptimeMatrixChange,
  UptimeMatrixHead,
  UptimeMatrixHint,
  UptimeMatrixRow,
  UptimeMatrixTabs,
} from "@/components/content/history/uptime-matrix";
import {
  UPTIME_COLUMNS,
  UPTIME_DOCS_URL,
  UPTIME_MATRIX,
  UPTIME_MODES,
  type UptimeCell,
  type UptimeMode,
  type UptimeRow,
} from "@/data/uptime-calculation.client";

const pct = (weight: number) => `${Math.round(weight * 100)}%`;

const weightOf = (cell: UptimeCell) => (typeof cell === "number" ? cell : 0);

function cellLabel(cell: UptimeCell, section: "monitors" | "reports") {
  if (cell === null) return "—";
  if (cell === "up") return "Up";
  if (cell === "ignored") return "Not counted";
  return section === "monitors" && cell === 1 ? "Down" : pct(cell);
}

function cellTone(cell: UptimeCell) {
  if (cell === "up") return "success";
  if (typeof cell !== "number" || cell === 0) return "muted";
  return cell === 1 ? "destructive" : "warning";
}

function Cell({
  cell,
  before,
  section,
}: {
  cell: UptimeCell;
  before: UptimeCell;
  section: "monitors" | "reports";
}) {
  const label = (
    <Text font="mono" tone={cellTone(cell)}>
      {cellLabel(cell, section)}
    </Text>
  );
  // a change in wording alone (Up vs Not counted) does not move the number
  if (cell === null || weightOf(cell) === weightOf(before)) return label;
  return (
    <UptimeMatrixChange before={cellLabel(before, section)}>
      {label}
    </UptimeMatrixChange>
  );
}

function MatrixTable({
  title,
  section,
  rows,
  before,
}: {
  title: string;
  section: "monitors" | "reports";
  rows: UptimeRow[];
  before: UptimeRow[];
}) {
  return (
    <UptimeMatrix>
      <TableHeader>
        <UptimeMatrixRow>
          <UptimeMatrixHead>{title}</UptimeMatrixHead>
          {UPTIME_COLUMNS.map((column) => (
            <UptimeMatrixHead key={column} value>
              {column}
            </UptimeMatrixHead>
          ))}
        </UptimeMatrixRow>
      </TableHeader>
      <TableBody>
        {rows.map((row, i) => (
          <UptimeMatrixRow key={row.key}>
            <UptimeMatrixCell>
              {row.label}
              {row.hint ? (
                <UptimeMatrixHint>
                  {" · "}
                  {row.hint}
                </UptimeMatrixHint>
              ) : null}
            </UptimeMatrixCell>
            {row.cells.map((cell, column) => (
              <UptimeMatrixCell key={UPTIME_COLUMNS[column]} value>
                <Cell
                  cell={cell}
                  before={before[i].cells[column]}
                  section={section}
                />
              </UptimeMatrixCell>
            ))}
          </UptimeMatrixRow>
        ))}
      </TableBody>
    </UptimeMatrix>
  );
}

/**
 * What counts against uptime under `mode`, per component kind. Cells that
 * count differently than under `configured` show the change.
 */
export function UptimeCalculation({
  mode,
  configured,
  onModeChange,
  children,
}: {
  mode: UptimeMode;
  configured: UptimeMode;
  onModeChange: (mode: UptimeMode) => void;
  /** shown under the tables, e.g. what switching would do to the page's uptime */
  children?: React.ReactNode;
}) {
  const current = UPTIME_MATRIX[mode];
  const before = UPTIME_MATRIX[configured];
  return (
    <Text as="div" size="sm">
      <Grid gap="3">
        <UptimeMatrixTabs
          value={mode}
          onValueChange={(next) => {
            const found = UPTIME_MODES.find((m) => m.value === next);
            if (found) onModeChange(found.value);
          }}
        >
          <TabsList>
            {UPTIME_MODES.map((m) => (
              <TabsTrigger key={m.value} value={m.value}>
                {m.label}
                {m.value === configured ? (
                  <Text tone="muted" font="mono" size="xs" weight="normal">
                    In use
                  </Text>
                ) : null}
              </TabsTrigger>
            ))}
          </TabsList>
        </UptimeMatrixTabs>
        <Text as="p" tone="muted">
          {UPTIME_MODES.find((m) => m.value === mode)?.meaning}
        </Text>
        <MatrixTable
          title="Monitor data"
          section="monitors"
          rows={current.monitors}
          before={before.monitors}
        />
        <MatrixTable
          title="Status reports"
          section="reports"
          rows={current.reports}
          before={before.reports}
        />
        <Text as="p" tone="muted">
          {mode === "manual"
            ? "Heartbeat monitors are counted by time, and only status reports count against them."
            : "Heartbeat monitors are counted by time: outages and reports both count against them, and an outage and a report over the same time count once."}
          {current.notes.map((note) => ` ${note}`)} Excuse a resolved outage in{" "}
          <Link href={`${UPTIME_DOCS_URL}#excused-outages`}>
            Monitors &gt; Outages
          </Link>
          .
        </Text>
        {children}
      </Grid>
    </Text>
  );
}

/** Impact picker hint: what each impact does to the page's uptime. */
export function ImpactUptimeHint() {
  return (
    <>
      Under Time per status a major outage counts{" "}
      {pct(impactUptimeWeight("major_outage"))} of the report's time as
      downtime, a partial outage {pct(impactUptimeWeight("partial_outage"))},
      degraded performance {pct(impactUptimeWeight("degraded_performance"))}.{" "}
      <Link href={`${UPTIME_DOCS_URL}#status-report-impact`}>Learn more</Link>
    </>
  );
}
