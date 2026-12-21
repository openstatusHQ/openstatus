import { variableNames } from "@openstatus/utils";

type Header = { key: string; value: string };

export type VariableUsageMonitor = {
  id: number;
  name: string;
  url?: string | null;
  body?: string | null;
  headers?: Header[] | null;
  otelHeaders?: Header[] | null;
};

/** The monitors whose resolved fields reference `{{key}}`. */
export function monitorsReferencing<T extends VariableUsageMonitor>(
  monitors: ReadonlyArray<T>,
  key: string,
): T[] {
  return monitors.filter((monitor) =>
    [
      monitor.url,
      monitor.body,
      ...(monitor.headers ?? []).map((header) => header.value),
      ...(monitor.otelHeaders ?? []).map((header) => header.value),
    ].some((text) => variableNames(text).includes(key)),
  );
}

const NAMED = 3;

/** The delete dialog's sentence: which monitors lose the value, or that none do. */
export function variableUsageDescription(
  key: string,
  monitors: ReadonlyArray<{ name: string }> | undefined,
): string {
  const reference = `{{${key}}}`;
  if (!monitors) {
    return `Monitors that still reference ${reference} send it as written from their next run.`;
  }
  if (monitors.length === 0) return `No monitor references ${reference}.`;
  const names = monitors.slice(0, NAMED).map((monitor) => monitor.name);
  const rest = monitors.length - names.length;
  const list =
    rest > 0 ? `${names.join(", ")} and ${rest} more` : names.join(", ");
  const count =
    monitors.length === 1 ? "1 monitor" : `${monitors.length} monitors`;
  return `Used by ${count}: ${list}. From the next run ${monitors.length === 1 ? "it sends" : "they send"} ${reference} as written.`;
}
