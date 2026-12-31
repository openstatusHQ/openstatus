import { describe, expect, test } from "vitest";

import type { ChecklyAssertion, ChecklyCheck } from "./api-types";
import { mapAssertions } from "./assertions";
import { MOCK_CHECKS } from "./fixtures";

function check(
  assertions: Partial<ChecklyAssertion>[],
  overrides: Partial<ChecklyCheck> = {},
): ChecklyCheck {
  const [base] = MOCK_CHECKS;
  if (!base?.request) throw new Error("fixture has no request");
  return {
    ...base,
    ...overrides,
    request: {
      ...base.request,
      assertions: assertions.map((a) => ({
        source: "STATUS_CODE",
        property: "",
        comparison: "EQUALS",
        target: "",
        regex: null,
        ...a,
      })),
    },
  };
}

const status = (compare: string, target: number) => ({
  version: "v1",
  type: "status",
  compare,
  target,
});

describe("mapAssertions", () => {
  test("maps status code assertions", () => {
    const result = mapAssertions(
      check([
        { comparison: "GREATER_THAN", target: "199" },
        { comparison: "LESS_THAN", target: "300" },
        { comparison: "NOT_EQUALS", target: "204" },
      ]),
    );
    expect(result).toEqual({
      assertions: [status("gt", 199), status("lt", 300), status("not_eq", 204)],
      unsupported: [],
    });
  });

  test("keeps failing 4xx and 5xx when only the body or headers are asserted", () => {
    const { assertions } = mapAssertions(
      check([
        { source: "TEXT_BODY", comparison: "CONTAINS", target: "Welcome" },
        {
          source: "HEADERS",
          property: "content-type",
          comparison: "CONTAINS",
          target: "html",
        },
        { source: "TEXT_BODY", comparison: "NOT_EMPTY" },
      ]),
    );
    expect(assertions).toEqual([
      status("lt", 400),
      {
        version: "v1",
        type: "textBody",
        compare: "contains",
        target: "Welcome",
      },
      {
        version: "v1",
        type: "header",
        compare: "contains",
        key: "content-type",
        target: "html",
      },
      { version: "v1", type: "textBody", compare: "not_empty", target: "" },
    ]);
  });

  test("expects an error status when the check should fail", () => {
    const shouldFail = { shouldFail: true };
    expect(mapAssertions(check([], shouldFail)).assertions).toEqual([
      status("gte", 400),
    ]);
    expect(
      mapAssertions(check([{ target: "403" }], shouldFail)).assertions,
    ).toEqual([status("eq", 403)]);
  });

  test("leaves checks without assertions on the default status check", () => {
    expect(mapAssertions(check([]))).toEqual({
      assertions: [],
      unsupported: [],
    });
  });

  test("lists the sources it can't represent", () => {
    const result = mapAssertions(
      check([
        { source: "JSON_BODY", property: "$.ok", target: "true" },
        { source: "RESPONSE_TIME", comparison: "LESS_THAN", target: "500" },
        { source: "TEXT_BODY", property: "id=(\\d+)", target: "1" },
        { source: "HEADERS", property: "etag", regex: "(.+)", target: "a" },
        { source: "HEADERS", comparison: "HAS_KEY", target: "etag" },
        { source: "STATUS_CODE", target: "{{EXPECTED_STATUS}}" },
      ]),
    );
    expect(result).toEqual({
      assertions: [],
      unsupported: [
        "JSON_BODY",
        "RESPONSE_TIME",
        "TEXT_BODY",
        "HEADERS",
        "STATUS_CODE",
      ],
    });
  });
});
