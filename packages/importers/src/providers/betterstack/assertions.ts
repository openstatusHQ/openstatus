import type { BetterstackMonitor } from "./api-types";

/** The subset of the `@openstatus/assertions` v1 format an import can produce. */
type MonitorAssertion = { version: "v1"; compare: string } & (
  | { type: "status"; target: number }
  | { type: "textBody"; target: string }
);

/**
 * Maps a monitor's check to assertions, and lists the checks that can't be
 * represented so the import can report them.
 *
 * No status assertion is added alongside a keyword check: unlike Checkly,
 * there is no evidence Better Stack fails a keyword monitor on status alone,
 * and adding one would make the import stricter than the original.
 */
export function mapAssertions(monitor: BetterstackMonitor): {
  assertions: MonitorAssertion[];
  unsupported: string[];
} {
  const attrs = monitor.attributes;
  const assertions: MonitorAssertion[] = [];
  const unsupported: string[] = [];

  if (attrs.monitor_type === "keyword" && attrs.required_keyword) {
    assertions.push({
      version: "v1",
      type: "textBody",
      compare: "contains",
      target: attrs.required_keyword,
    });
  }

  if (attrs.monitor_type === "keyword_absence" && attrs.required_keyword) {
    assertions.push({
      version: "v1",
      type: "textBody",
      compare: "not_contains",
      target: attrs.required_keyword,
    });
  }

  // Codes only govern expected_status_code monitors; reading them elsewhere
  // would narrow e.g. a plain 2xx `status` monitor to a single code.
  if (attrs.monitor_type === "expected_status_code") {
    const codes = [...new Set(attrs.expected_status_codes)].sort(
      (a, b) => a - b,
    );
    if (codes.length === 1 && isStatusCode(codes[0])) {
      assertions.push({
        version: "v1",
        type: "status",
        compare: "eq",
        target: codes[0],
      });
    } else if (
      codes.length > 1 &&
      codes.every(isStatusCode) &&
      codes[codes.length - 1] - codes[0] === codes.length - 1
    ) {
      assertions.push(
        { version: "v1", type: "status", compare: "gte", target: codes[0] },
        {
          version: "v1",
          type: "status",
          compare: "lt",
          target: codes[codes.length - 1] + 1,
        },
      );
    } else if (codes.length > 0) {
      // Assertions are AND with no "one of", so a non-contiguous set like
      // [200, 301] has no exact equivalent; two `eq` assertions would leave
      // the monitor permanently down. Report it instead of guessing.
      unsupported.push(`expected_status_codes [${codes.join(", ")}]`);
    }
  }

  return { assertions, unsupported };
}

function isStatusCode(code: number): boolean {
  return Number.isInteger(code) && code >= 100 && code <= 599;
}
