import type { Assertion } from "@openstatus/assertions";

type Schema = Assertion["schema"];

const compareSymbol: Record<Schema["compare"], string> = {
  eq: "=",
  not_eq: "≠",
  gt: ">",
  gte: "≥",
  lt: "<",
  lte: "≤",
  contains: "contains",
  not_contains: "does not contain",
  empty: "is empty",
  not_empty: "is not empty",
};

/** What an assertion checks; the key of its property row. */
export const assertionLabel = (schema: Schema) => labels[schema.type];

const labels: Record<Schema["type"], string> = {
  status: "Status code",
  header: "Header",
  textBody: "Text body",
  jsonBody: "JSON body",
  dnsRecord: "DNS record",
};

/** What it expects: "= 200", "content-type contains json", "is empty". */
export function assertionCondition(schema: Schema) {
  const subject =
    schema.type === "jsonBody"
      ? schema.path
      : "key" in schema
        ? schema.key
        : undefined;
  // these two ignore the target
  const target =
    schema.compare === "empty" || schema.compare === "not_empty"
      ? undefined
      : schema.target;
  return [subject, compareSymbol[schema.compare], target]
    .filter((part) => part !== undefined)
    .join(" ");
}
