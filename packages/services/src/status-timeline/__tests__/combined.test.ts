import { describe, expect, test } from "vitest";

import { slaMonth } from "../combined";

const HOUR = 3_600_000;

describe("slaMonth", () => {
  const month = 30 * 24 * HOUR;

  test("judges the unrounded ratio and floors the display", () => {
    // 64s of a 30-day month is 99.99753%: above 99.99, shown floored
    expect(slaMonth(64_000, month, 99_990)).toMatchObject({
      percentage: 99.997,
      met: true,
    });
    // 99.5% allows 3.6h in 30 days
    expect(slaMonth(3.6 * HOUR, month, 99_500)?.met).toBe(true);
    expect(slaMonth(3.6 * HOUR + 1000, month, 99_500)).toMatchObject({
      percentage: 99.499,
      met: false,
    });
  });

  test("a value that would round up to the target is still missed", () => {
    // 99.98987% must not pass 99.99
    const total = 1_000_000_000;
    expect(slaMonth(101_300, total, 99_990)).toMatchObject({
      percentage: 99.989,
      met: false,
    });
  });

  test("no time, no verdict", () => {
    expect(slaMonth(0, 0, 99_500)).toBeNull();
  });
});
