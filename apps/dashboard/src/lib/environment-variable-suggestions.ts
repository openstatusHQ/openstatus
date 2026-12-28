import type { VariableSuggestion } from "@openstatus/ui/lib/variable-suggestions";

import { maskValue } from "./mask";

/** The workspace's variables as `{{` suggestions: sorted by key, each with its value masked as the table shows it. */
export function variableSuggestions(
  variables: ReadonlyArray<{ key: string; value: string }> | undefined,
): VariableSuggestion[] {
  if (!variables) return [];
  return [...variables]
    .sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0))
    .map(({ key, value }) => ({
      key,
      detail: maskValue(value, { visible: "end" }),
    }));
}
