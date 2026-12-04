import { DEFAULT_IMPACT_WEIGHTS } from "@openstatus/db/src/schema/sla_policies/constants";
import { describe, expect, test } from "vitest";

import { combinedDowntimeMs, slaMonth } from "../combined";
import type { Event } from "../events";

const HOUR = 3_600_000;
const window = { start: 0, end: 100 * HOUR, now: 100 * HOUR };
const at = (hours: number) => new Date(hours * HOUR);

function outage(from: number, to: number): Event {
  return {
    id: 1,
    name: "Downtime",
    from: at(from),
    to: at(to),
    type: "incident",
    status: "error",
  };
}

function report(
  from: number,
  to: number,
  impact: "degraded_performance" | "partial_outage" | "major_outage",
): Event {
  return {
    id: 2,
    name: "Report",
    from: at(from),
    to: at(to),
    type: "report",
    status: "error",
    impactIntervals: [{ from: at(from), to: at(to), impact }],
  };
}

const full = { degraded: 100, partialOutage: 100, majorOutage: 100 };

describe("combinedDowntimeMs", () => {
  test("overlapping outages on two components count once", () => {
    const components = [
      { events: [outage(0, 2)], reportsOnly: false },
      { events: [outage(1, 3)], reportsOnly: false },
    ];
    expect(combinedDowntimeMs(components, window, DEFAULT_IMPACT_WEIGHTS)).toBe(
      3 * HOUR,
    );
  });

  test("default weights match the page: partial counts half, degraded nothing", () => {
    const components = [
      { events: [report(0, 2, "partial_outage")], reportsOnly: false },
      { events: [report(4, 6, "degraded_performance")], reportsOnly: true },
    ];
    expect(combinedDowntimeMs(components, window, DEFAULT_IMPACT_WEIGHTS)).toBe(
      1 * HOUR,
    );
  });

  test("policy weights apply to report impacts only", () => {
    const components = [
      { events: [report(0, 2, "partial_outage")], reportsOnly: false },
      { events: [report(4, 6, "degraded_performance")], reportsOnly: true },
    ];
    expect(combinedDowntimeMs(components, window, full)).toBe(4 * HOUR);
    // a monitor outage counts in full whatever the weights say
    expect(
      combinedDowntimeMs(
        [{ events: [outage(0, 2)], reportsOnly: false }],
        window,
        { degraded: 0, partialOutage: 0, majorOutage: 0 },
      ),
    ).toBe(2 * HOUR);
  });
});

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
