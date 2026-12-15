import { useLocalStorage } from "@openstatus/ui/hooks/use-local-storage";

/** Percentages a month can be highlighted below. */
export const HIGHLIGHT_THRESHOLDS = [99, 99.5, 99.9, 99.95, 99.99] as const;
export type HighlightThreshold = (typeof HIGHLIGHT_THRESHOLDS)[number];

const STORAGE_KEY = "history-highlight-below";

/**
 * The percentage under which History months read red. A viewing preference
 * kept in this browser, shared by every History page; null for none.
 */
export function useHighlightThreshold() {
  const [stored, setStored] = useLocalStorage<number | null>(STORAGE_KEY, null);
  const threshold =
    HIGHLIGHT_THRESHOLDS.find((value) => value === stored) ?? null;
  const setThreshold: (next: HighlightThreshold | null) => void = setStored;
  return [threshold, setThreshold] as const;
}

export function isBelowThreshold(
  value: number | null | undefined,
  threshold: number | null,
) {
  return (
    threshold !== null &&
    value !== null &&
    value !== undefined &&
    value < threshold
  );
}

/** What a cell's tone says in color, in words for a screen reader; nothing without a value or a threshold. */
export function thresholdNote(
  value: number | null | undefined,
  threshold: number | null,
) {
  if (value === null || value === undefined || threshold === null) return;
  return value < threshold
    ? `below ${threshold}%`
    : `at or above ${threshold}%`;
}

/** A cell's tone: red under the threshold, green at or over it, plain without one. */
export function thresholdTone(
  value: number | null | undefined,
  threshold: number | null,
) {
  if (value === null || value === undefined) return "faint";
  if (threshold === null) return "foreground";
  return value < threshold ? "destructive" : "success";
}
