import type { ColumnDef } from "@tanstack/react-table";

import type { HistoryRow } from "@/data/status-page-history";

// The table only pages the rows: the month cells are laid out by `MonthTable`.
export const columns: ColumnDef<HistoryRow>[] = [{ id: "component" }];
