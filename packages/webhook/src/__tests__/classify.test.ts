import { describe, expect, test } from "vitest";

import { classifyAttempt } from "../classify";

describe("classifyAttempt", () => {
  test.each([200, 201, 202, 204, 299])("%i is success", (status) => {
    expect(classifyAttempt({ status })).toBe("success");
  });

  test("410 is gone", () => {
    expect(classifyAttempt({ status: 410 })).toBe("gone");
  });

  test.each([100, 199, 301, 302, 400, 401, 403, 404, 408, 429, 500, 502, 503])(
    "%i is retried",
    (status) => {
      expect(classifyAttempt({ status })).toBe("retry");
    },
  );

  test("a thrown error is retried", () => {
    expect(classifyAttempt({ error: new Error("fetch failed") })).toBe("retry");
    expect(
      classifyAttempt({ error: new DOMException("timed out", "TimeoutError") }),
    ).toBe("retry");
    expect(classifyAttempt({ error: "blocked" })).toBe("retry");
  });
});
