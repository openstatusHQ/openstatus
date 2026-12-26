import { describe, expect, test } from "vitest";

import type { BetterstackMonitor } from "./api-types";
import { mapAssertions } from "./assertions";
import {
  MOCK_CONTIGUOUS_STATUS_MONITOR,
  MOCK_KEYWORD_ABSENCE_MONITOR,
  MOCK_MONITORS,
} from "./fixtures";

function withAttributes(
  attrs: Partial<BetterstackMonitor["attributes"]>,
): BetterstackMonitor {
  return {
    ...MOCK_MONITORS[0],
    attributes: { ...MOCK_MONITORS[0].attributes, ...attrs },
  };
}

describe("mapAssertions", () => {
  test("maps a keyword check to a textBody contains assertion, with no status assertion", () => {
    const { assertions, unsupported } = mapAssertions(MOCK_MONITORS[1]);
    expect(assertions).toEqual([
      {
        version: "v1",
        type: "textBody",
        compare: "contains",
        target: "Welcome",
      },
    ]);
    expect(unsupported).toEqual([]);
  });

  test("maps a keyword_absence check to a textBody not_contains assertion", () => {
    const { assertions, unsupported } = mapAssertions(
      MOCK_KEYWORD_ABSENCE_MONITOR,
    );
    expect(assertions).toEqual([
      {
        version: "v1",
        type: "textBody",
        compare: "not_contains",
        target: "error",
      },
    ]);
    expect(unsupported).toEqual([]);
  });

  test.each([null, ""])(
    "emits nothing for a keyword check with required_keyword %s",
    (required_keyword) => {
      for (const monitor_type of ["keyword", "keyword_absence"]) {
        const { assertions, unsupported } = mapAssertions(
          withAttributes({ monitor_type, required_keyword }),
        );
        expect(assertions).toEqual([]);
        expect(unsupported).toEqual([]);
      }
    },
  );

  test("maps a single expected status code to an eq assertion", () => {
    const { assertions, unsupported } = mapAssertions(
      withAttributes({
        monitor_type: "expected_status_code",
        expected_status_codes: [201],
      }),
    );
    expect(assertions).toEqual([
      { version: "v1", type: "status", compare: "eq", target: 201 },
    ]);
    expect(unsupported).toEqual([]);
  });

  test("deduplicates repeated expected status codes", () => {
    const { assertions } = mapAssertions(
      withAttributes({
        monitor_type: "expected_status_code",
        expected_status_codes: [200, 200],
      }),
    );
    expect(assertions).toEqual([
      { version: "v1", type: "status", compare: "eq", target: 200 },
    ]);
  });

  test("maps a contiguous range of codes to gte/lt assertions", () => {
    const { assertions, unsupported } = mapAssertions(
      MOCK_CONTIGUOUS_STATUS_MONITOR,
    );
    expect(assertions).toEqual([
      { version: "v1", type: "status", compare: "gte", target: 200 },
      { version: "v1", type: "status", compare: "lt", target: 203 },
    ]);
    expect(unsupported).toEqual([]);
  });

  test("reports a non-contiguous set instead of emitting an always-down check", () => {
    // MOCK_MONITORS[2] expects [200, 301]: "200 or 301" has no exact v1
    // equivalent, and two eq assertions in AND would never pass.
    const { assertions, unsupported } = mapAssertions(MOCK_MONITORS[2]);
    expect(assertions).toEqual([]);
    expect(unsupported).toEqual(["expected_status_codes [200, 301]"]);
  });

  test("does not narrow a plain status monitor by residual codes", () => {
    // MOCK_MONITORS[0] is a `status` (2xx) monitor carrying [200].
    const { assertions, unsupported } = mapAssertions(MOCK_MONITORS[0]);
    expect(assertions).toEqual([]);
    expect(unsupported).toEqual([]);
  });

  test("emits nothing for an expected_status_code monitor without codes", () => {
    const { assertions, unsupported } = mapAssertions(
      withAttributes({
        monitor_type: "expected_status_code",
        expected_status_codes: [],
      }),
    );
    expect(assertions).toEqual([]);
    expect(unsupported).toEqual([]);
  });
});
