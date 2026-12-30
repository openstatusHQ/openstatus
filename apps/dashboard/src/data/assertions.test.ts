import { describe, expect, it } from "vitest";

import { assertionCondition, assertionLabel } from "./assertions";

const version = "v1" as const;

describe("assertion rows", () => {
  it.each([
    [
      { version, type: "status", compare: "eq", target: 200 },
      "Status code",
      "= 200",
    ],
    [
      {
        version,
        type: "header",
        compare: "contains",
        key: "content-type",
        target: "json",
      },
      "Header",
      "content-type contains json",
    ],
    [
      { version, type: "textBody", compare: "not_empty", target: "" },
      "Text body",
      "is not empty",
    ],
    [
      {
        version,
        type: "jsonBody",
        path: "$.ok",
        compare: "not_eq",
        target: "false",
      },
      "JSON body",
      "$.ok ≠ false",
    ],
    [
      {
        version,
        type: "dnsRecord",
        key: "A",
        compare: "eq",
        target: "1.1.1.1",
      },
      "DNS record",
      "A = 1.1.1.1",
    ],
  ] as const)("describes %o", (schema, label, condition) => {
    expect(assertionLabel(schema)).toBe(label);
    expect(assertionCondition(schema)).toBe(condition);
  });
});
