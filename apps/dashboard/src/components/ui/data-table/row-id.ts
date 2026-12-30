/**
 * A table row's id: the record's own where it has one, its index otherwise.
 * By index, a selection stays on the position when a refetch reorders the rows.
 */
export function recordRowId(row: unknown, index: number) {
  const id = (row as { id?: unknown } | null)?.id;
  return typeof id === "string" || typeof id === "number"
    ? String(id)
    : String(index);
}

/**
 * Example rows `times` over, for a table under a billing overlay: the fade
 * leaves the first few readable. Each copy gets its own ids, as the table
 * keys its rows by them.
 */
export function repeatRows<TRow extends { id: number }>(
  rows: TRow[],
  times: number,
) {
  const span = Math.max(0, ...rows.map((row) => row.id));
  return Array.from({ length: times }, (_, copy) =>
    rows.map((row) => ({ ...row, id: row.id + copy * span })),
  ).flat();
}
