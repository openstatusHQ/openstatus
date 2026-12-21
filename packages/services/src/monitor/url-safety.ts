import { assertSafeUrlSync, hasVariable } from "@openstatus/utils";

import { ValidationError } from "../errors";

/**
 * Reject monitor URLs pointing at private/internal infrastructure.
 *
 * Only `http` is checked: TCP takes `host:port` and DNS a bare hostname,
 * neither of which parses as a URL, and TCP documents private targets as a
 * supported input. A URL with a `{{KEY}}` placeholder is not a URL until it
 * is resolved at run time, so it is not checked here.
 */
export function assertMonitorUrlSafe(args: {
  jobType: string;
  url: string;
}): void {
  if (args.jobType !== "http") return;
  if (hasVariable(args.url)) return;

  try {
    assertSafeUrlSync(args.url);
  } catch (err) {
    throw new ValidationError(
      err instanceof Error ? err.message : "Invalid URL",
      err,
    );
  }
}
