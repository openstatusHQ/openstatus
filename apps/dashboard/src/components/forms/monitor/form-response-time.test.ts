import { describe, expect, it } from "vitest";

import { responseTimeSchema } from "./form-response-time";

describe("responseTimeSchema", () => {
  it("rejects a degraded threshold above the timeout, on the degraded field", () => {
    const result = responseTimeSchema.safeParse({
      degradedAfter: "1000",
      timeout: "100",
    });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.path).toEqual(["degradedAfter"]);
  });

  it("accepts a threshold equal to or under the timeout, and none at all", () => {
    expect(
      responseTimeSchema.safeParse({ degradedAfter: 100, timeout: 100 })
        .success,
    ).toBe(true);
    expect(
      responseTimeSchema.safeParse({ degradedAfter: 30_000, timeout: 45_000 })
        .success,
    ).toBe(true);
    expect(responseTimeSchema.safeParse({ timeout: 45_000 }).success).toBe(
      true,
    );
  });
});
