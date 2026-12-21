import {
  assertSafeUrlSync,
  hasVariable,
  resolveVariables,
  variableNames,
} from "@openstatus/utils";

type Header = { key: string; value: string };

export type VariableUsageMonitor = {
  id: number;
  name: string;
  jobType?: string | null;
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

/** Up to three names, then how many more: `A, B, C and 2 more`. */
export function monitorNames(monitors: ReadonlyArray<{ name: string }>) {
  const names = monitors.slice(0, NAMED).map((monitor) => monitor.name);
  const rest = monitors.length - names.length;
  return rest > 0 ? `${names.join(", ")} and ${rest} more` : names.join(", ");
}

/** `Used by 2 monitors: A, B.`, or `null` when no monitor uses the key. */
export function usedBySentence(
  monitors: ReadonlyArray<{ name: string }>,
): string | null {
  if (monitors.length === 0) return null;
  const count =
    monitors.length === 1 ? "1 monitor" : `${monitors.length} monitors`;
  return `Used by ${count}: ${monitorNames(monitors)}.`;
}

/** The delete dialog's sentence: which monitors lose the value, or that none do. */
export function variableUsageDescription(
  key: string,
  monitors: ReadonlyArray<{ name: string }> | undefined,
): string {
  const reference = `{{${key}}}`;
  if (!monitors) {
    return `Monitors that still reference ${reference} send it as written from their next run.`;
  }
  const usedBy = usedBySentence(monitors);
  if (!usedBy) return `No monitor references ${reference}.`;
  return `${usedBy} From the next run ${monitors.length === 1 ? "it sends" : "they send"} ${reference} as written.`;
}

export type VariableValueCheck<T> = {
  usedBy: T[];
  /** HTTP monitors whose URL, resolved with the value, does not parse as an http(s) URL. */
  invalidUrl: T[];
  /** HTTP monitors whose URL, resolved with the value, has a private or internal host. */
  privateUrl: T[];
};

/**
 * Which monitors reference `key`, and whose HTTP URL the candidate value would
 * break. Other keys resolve to their stored values; a URL that still holds a
 * placeholder after that is not checked.
 */
export function checkVariableValue<
  T extends VariableUsageMonitor & { jobType: string },
>(
  monitors: ReadonlyArray<T>,
  key: string,
  value: string,
  variables: ReadonlyArray<{ key: string; value: string }>,
): VariableValueCheck<T> {
  const usedBy = monitorsReferencing(monitors, key);
  const result: VariableValueCheck<T> = {
    usedBy,
    invalidUrl: [],
    privateUrl: [],
  };
  if (!value) return result;

  const resolved = {
    ...Object.fromEntries(variables.map((v) => [v.key, v.value])),
    [key]: value,
  };
  for (const monitor of usedBy) {
    // tcp, dns, icmp and grpc targets are `host:port`, not URLs
    if (monitor.jobType !== "http" || !monitor.url) continue;
    if (!variableNames(monitor.url).includes(key)) continue;
    const url = resolveVariables(monitor.url, resolved);
    if (hasVariable(url)) continue;

    let parsed: URL;
    try {
      parsed = new URL(url);
    } catch {
      result.invalidUrl.push(monitor);
      continue;
    }
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      result.invalidUrl.push(monitor);
      continue;
    }
    try {
      assertSafeUrlSync(url);
    } catch {
      result.privateUrl.push(monitor);
    }
  }
  return result;
}
