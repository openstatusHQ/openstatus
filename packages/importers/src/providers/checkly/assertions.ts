import type { ChecklyAssertion, ChecklyCheck } from "./api-types";

const NUMBER_COMPARE: Record<string, string> = {
  EQUALS: "eq",
  NOT_EQUALS: "not_eq",
  GREATER_THAN: "gt",
  LESS_THAN: "lt",
};

// Checkly's GREATER_THAN / LESS_THAN are numeric; openstatus would compare text.
const STRING_COMPARE: Record<string, string> = {
  EQUALS: "eq",
  NOT_EQUALS: "not_eq",
  CONTAINS: "contains",
  NOT_CONTAINS: "not_contains",
  IS_EMPTY: "empty",
  NOT_EMPTY: "not_empty",
};

/** The subset of the `@openstatus/assertions` v1 format an import can produce. */
type MonitorAssertion = { version: "v1"; compare: string } & (
  | { type: "status"; target: number }
  | { type: "header"; key: string; target: string }
  | { type: "textBody"; target: string }
);

function mapAssertion(assertion: ChecklyAssertion): MonitorAssertion | null {
  const { source, property, comparison, target, regex } = assertion;
  // openstatus can't extract with a regex or resolve a {{CHECKLY_VARIABLE}}.
  if (regex || target.includes("{{")) return null;

  if (source === "STATUS_CODE") {
    const compare = NUMBER_COMPARE[comparison];
    const status = Number(target);
    if (!compare || !Number.isInteger(status) || status <= 0) return null;
    return { version: "v1", type: "status", compare, target: status };
  }

  const compare = STRING_COMPARE[comparison];
  if (!compare) return null;
  if (source === "HEADERS" && property) {
    return { version: "v1", type: "header", compare, key: property, target };
  }
  // On a text body, `property` is the regex to extract with.
  if (source === "TEXT_BODY" && !property) {
    return { version: "v1", type: "textBody", compare, target };
  }
  // The HTTP checker evaluates neither JSON_BODY nor RESPONSE_TIME.
  return null;
}

/**
 * Maps a check's assertions, and lists the sources of those that can't be
 * represented so the import can report them.
 */
export function mapAssertions(check: ChecklyCheck): {
  assertions: MonitorAssertion[];
  unsupported: string[];
} {
  const assertions: MonitorAssertion[] = [];
  const unsupported = new Set<string>();
  if (!check.request) return { assertions, unsupported: [] };

  for (const assertion of check.request.assertions) {
    const mapped = mapAssertion(assertion);
    if (mapped) assertions.push(mapped);
    else unsupported.add(assertion.source);
  }

  // Checkly also fails any 4xx/5xx (inverted by `shouldFail`). openstatus drops
  // its own status check once a monitor has assertions, so make it explicit.
  const hasStatus = assertions.some((a) => a.type === "status");
  if (!hasStatus && (check.shouldFail || assertions.length > 0)) {
    assertions.unshift({
      version: "v1",
      type: "status",
      compare: check.shouldFail ? "gte" : "lt",
      target: 400,
    });
  }

  return { assertions, unsupported: Array.from(unsupported) };
}
