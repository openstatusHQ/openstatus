"use client";

import { Stack } from "@openstatus/ui/components/custom/stack";
import type { Row } from "@tanstack/react-table";

import { AlertSourceActions } from "@/components/dropdowns/alert-source-actions";

import type { AlertSourceRow } from "./columns";

export function DataTableRowActions({ row }: { row: Row<AlertSourceRow> }) {
  return (
    <Stack direction="row" justify="end">
      <AlertSourceActions source={row.original} />
    </Stack>
  );
}
