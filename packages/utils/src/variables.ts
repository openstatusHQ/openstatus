import type { CheckerMonitor } from "./checker-payload";
import { assertSafeUrlSync } from "./ssrf";

/** A workspace's environment variables, key → value. */
export type EnvironmentVariables = Record<string, string>;

/** Where a value lands: header values refuse control characters, plain text takes any value. */
export type VariableContext = "plain" | "header";

export const ENVIRONMENT_VARIABLE_KEY_PATTERN = "[A-Za-z_][A-Za-z0-9_]{0,63}";
export const ENVIRONMENT_VARIABLE_KEY = new RegExp(
  `^${ENVIRONMENT_VARIABLE_KEY_PATTERN}$`,
);

// Build a fresh regex per call: a shared `g` regex carries `lastIndex` between callers.
const placeholder = () =>
  new RegExp(`\\{\\{(${ENVIRONMENT_VARIABLE_KEY_PATTERN})\\}\\}`, "g");

/** A value can go into a header value only without CR, LF or any other control character (< 0x20, 0x7f). */
export function isHeaderSafeValue(value: string): boolean {
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code < 0x20 || code === 0x7f) return false;
  }
  return true;
}

// own keys only, so `{{constructor}}` never resolves to a prototype member
function lookup(
  variables: EnvironmentVariables,
  key: string,
): string | undefined {
  return Object.prototype.hasOwnProperty.call(variables, key)
    ? variables[key]
    : undefined;
}

/**
 * Replaces each `{{KEY}}` by its value in one pass. A key without a value
 * (unknown, or an empty string) stays as written, as does one whose value a
 * header cannot carry.
 */
export function resolveVariables(
  text: string,
  variables: EnvironmentVariables | null | undefined,
  context: VariableContext = "plain",
): string {
  if (!variables) return text;
  return text.replace(placeholder(), (match: string, key: string) => {
    const value = lookup(variables, key);
    if (!value) return match;
    if (context === "header" && !isHeaderSafeValue(value)) return match;
    return value;
  });
}

/** True when the text contains a well-formed `{{KEY}}` placeholder, known or not. */
export function hasVariable(text: string | null | undefined): boolean {
  return !!text && placeholder().test(text);
}

/** Keys referenced in the text, each once, in order of first use. */
export function variableNames(text: string | null | undefined): string[] {
  if (!text) return [];
  const names = new Set<string>();
  for (const match of text.matchAll(placeholder())) {
    if (match[1]) names.add(match[1]);
  }
  return [...names];
}

/** Keys referenced in any of the texts that are not in `known`, each once, in order of first use. */
export function unknownVariables(
  texts: ReadonlyArray<string | null | undefined>,
  known: Iterable<string>,
): string[] {
  const knownKeys = new Set(known);
  const unknown = new Set<string>();
  for (const text of texts) {
    for (const name of variableNames(text)) {
      if (!knownKeys.has(name)) unknown.add(name);
    }
  }
  return [...unknown];
}

/** Keys referenced in the header values whose value would be refused there. */
export function unsafeHeaderVariables(
  headerValues: ReadonlyArray<string | null | undefined>,
  variables: EnvironmentVariables | null | undefined,
): string[] {
  if (!variables) return [];
  const unsafe = new Set<string>();
  for (const text of headerValues) {
    for (const name of variableNames(text)) {
      const value = lookup(variables, name);
      if (value && !isHeaderSafeValue(value)) unsafe.add(name);
    }
  }
  return [...unsafe];
}

/** True when a field that `resolveCheckerMonitor` resolves contains a placeholder. */
export function monitorHasVariable(monitor: CheckerMonitor): boolean {
  return (
    hasVariable(monitor.url) ||
    hasVariable(monitor.body) ||
    monitor.headers.some((header) => hasVariable(header.value)) ||
    monitor.otelHeaders.some((header) => hasVariable(header.value))
  );
}

/**
 * Resolves `url`, header values, `body` and OTel header values. Header names,
 * `assertions`, `otelEndpoint` and `grpcService` are left as stored. Returns
 * the monitor itself when there is nothing to resolve; never mutates it.
 */
export function resolveCheckerMonitor<T extends CheckerMonitor>(
  monitor: T,
  variables: EnvironmentVariables | null | undefined,
): T {
  if (!variables || Object.keys(variables).length === 0) return monitor;
  if (!monitorHasVariable(monitor)) return monitor;

  const resolveHeaders = (headers: CheckerMonitor["headers"]) =>
    headers.map((header) => ({
      ...header,
      value: resolveVariables(header.value, variables, "header"),
    }));

  return {
    ...monitor,
    url: resolveVariables(monitor.url, variables),
    body:
      monitor.body === null ? null : resolveVariables(monitor.body, variables),
    headers: resolveHeaders(monitor.headers),
    otelHeaders: resolveHeaders(monitor.otelHeaders),
  };
}

/** True when the URL names openstatus itself; checks are never sent there. */
export function isSelfRequestUrl(url: string): boolean {
  return url.includes("openstatus.dev");
}

/** True when a cloud check must not go to the URL: not a valid http(s) URL, a private or internal address, or openstatus. */
export function isRefusedCheckUrl(url: string): boolean {
  try {
    assertSafeUrlSync(url);
  } catch {
    return true;
  }
  return isSelfRequestUrl(url);
}

/**
 * `resolveCheckerMonitor` for a cloud check. When variables turn an HTTP
 * monitor's URL into a refused one, the URL is sent as written (and the check
 * fails) while the other fields still resolve; `refusedUrl` reports it.
 */
export function resolveCheckerMonitorForDispatch<T extends CheckerMonitor>(
  monitor: T,
  variables: EnvironmentVariables | null | undefined,
): { monitor: T; refusedUrl: boolean } {
  const resolved = resolveCheckerMonitor(monitor, variables);
  if (
    monitor.jobType !== "http" ||
    resolved.url === monitor.url ||
    !isRefusedCheckUrl(resolved.url)
  ) {
    return { monitor: resolved, refusedUrl: false };
  }
  return { monitor: { ...resolved, url: monitor.url }, refusedUrl: true };
}
