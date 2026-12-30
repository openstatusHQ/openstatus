"use client";

import { Stack } from "@openstatus/ui/components/custom/stack";
import type { Row } from "@tanstack/react-table";

import { EscalationPathActions } from "@/components/dropdowns/escalation-path-actions";

import type { EscalationPathRow } from "./columns";

export function DataTableRowActions({ row }: { row: Row<EscalationPathRow> }) {
  return (
    <Stack direction="row" justify="end">
      <EscalationPathActions path={row.original} />
    </Stack>
  );
}
