import {
  assertSafeUrlSync,
  hasVariable,
  variableNames,
} from "@openstatus/utils";

import { ValidationError } from "../errors";

const SCHEME_PREFIX = /^[A-Za-z][A-Za-z0-9+.-]*:\/\//;

/** The URL to check with each `{{KEY}}` made neutral, or `null` when the host is a placeholder. */
function checkableUrl(url: string): string | null {
  if (!hasVariable(url)) return url;

  const scheme = url.match(SCHEME_PREFIX)?.[0];
  if (scheme) {
    const rest = url.slice(scheme.length);
    // URL parsers end an http authority at a backslash too
    const authority = rest.slice(0, rest.search(/[/\\?#]|$/));
    const hostPort = authority.slice(authority.lastIndexOf("@") + 1);
    if (hasVariable(hostPort)) return null;
  } else if (url.startsWith(`{{${variableNames(url)[0]}}}`)) {
    return null;
  }

  return variableNames(url).reduce(
    (neutral, name) => neutral.replaceAll(`{{${name}}}`, "x"),
    url,
  );
}

/**
 * Reject monitor URLs pointing at private/internal infrastructure.
 *
 * Only `http` is checked: TCP takes `host:port` and DNS a bare hostname,
 * neither of which parses as a URL, and TCP documents private targets as a
 * supported input. A `{{KEY}}` in the host or port leaves the host unknown
 * until run time, so such a URL is not checked here.
 */
export function assertMonitorUrlSafe(args: {
  jobType: string;
  url: string;
}): void {
  if (args.jobType !== "http") return;
  const url = checkableUrl(args.url);
  if (url === null) return;

  try {
    assertSafeUrlSync(url);
  } catch (err) {
    throw new ValidationError(
      err instanceof Error ? err.message : "Invalid URL",
      err,
    );
  }
}
