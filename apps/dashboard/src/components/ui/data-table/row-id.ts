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
