import { describe, expect, it } from "vitest";

import {
  computeWaitUntilSeconds,
  formatDurationSeconds,
  getLocalWallClock,
  getNextWorkingHoursStart,
  isInWorkingHours,
  isValidClockTime,
  isValidTimeZone,
  parseClockMinutes,
  parseDurationSeconds,
  tryParseDurationSeconds,
} from "../time";

describe("isValidTimeZone", () => {
  it("accepts valid IANA timezones", () => {
    expect(isValidTimeZone("UTC")).toBe(true);
    expect(isValidTimeZone("Europe/Paris")).toBe(true);
    expect(isValidTimeZone("America/New_York")).toBe(true);
  });

  it("rejects invalid or empty timezones", () => {
    expect(isValidTimeZone("")).toBe(false);
    expect(isValidTimeZone("Mars/Olympus")).toBe(false);
    expect(isValidTimeZone("Not/A_Zone")).toBe(false);
  });
});

describe("duration parsing and formatting", () => {
  it("parses valid duration strings", () => {
    expect(parseDurationSeconds("1s")).toBe(1);
    expect(parseDurationSeconds("30s")).toBe(30);
    expect(parseDurationSeconds("5m")).toBe(300);
    expect(parseDurationSeconds("1h30m")).toBe(5400);
    expect(parseDurationSeconds("3d")).toBe(259_200);
    expect(parseDurationSeconds("7d")).toBe(604_800);
  });

  it("rejects invalid, zero, out-of-range, and overflowing durations", () => {
    expect(tryParseDurationSeconds("")).toBeNull();
    expect(tryParseDurationSeconds("0s")).toBeNull();
    expect(tryParseDurationSeconds("0m0s")).toBeNull();
    expect(tryParseDurationSeconds("7d1s")).toBeNull();
    expect(tryParseDurationSeconds("8d")).toBeNull();
    expect(tryParseDurationSeconds("-5m")).toBeNull();
    expect(tryParseDurationSeconds("5w")).toBeNull();
    expect(tryParseDurationSeconds("5")).toBeNull();
    expect(tryParseDurationSeconds("99999999999999999999d")).toBeNull();
    expect(() => parseDurationSeconds("0s")).toThrow();
    expect(() => parseDurationSeconds("99999999999999999999d")).toThrow();
  });

  it("formats duration seconds compactly", () => {
    expect(formatDurationSeconds(1)).toBe("1s");
    expect(formatDurationSeconds(300)).toBe("5m");
    expect(formatDurationSeconds(5400)).toBe("1h30m");
    expect(formatDurationSeconds(259_200)).toBe("3d");
    expect(formatDurationSeconds(90_061)).toBe("1d1h1m1s");
  });
});

describe("clock time helpers", () => {
  it("validates strict 24-hour HH:MM strings", () => {
    expect(isValidClockTime("00:00")).toBe(true);
    expect(isValidClockTime("09:00")).toBe(true);
    expect(isValidClockTime("23:59")).toBe(true);
    expect(isValidClockTime("9:00")).toBe(false);
    expect(isValidClockTime("24:00")).toBe(false);
    expect(isValidClockTime("12:60")).toBe(false);
    expect(isValidClockTime("12:0")).toBe(false);
  });

  it("parses HH:MM to minutes since midnight", () => {
    expect(parseClockMinutes("00:00")).toBe(0);
    expect(parseClockMinutes("09:30")).toBe(570);
    expect(parseClockMinutes("23:59")).toBe(1439);
  });
});

describe("getLocalWallClock", () => {
  it("decomposes UTC instants into local wall-clock parts", () => {
    // 2026-03-02 is a Monday; Paris is CET (UTC+1)
    const parts = getLocalWallClock(
      new Date("2026-03-02T08:15:30.000Z"),
      "Europe/Paris",
    );
    expect(parts).toEqual({
      year: 2026,
      month: 3,
      day: 2,
      weekday: "mon",
      weekdayIndex: 0,
      hour: 9,
      minute: 15,
      second: 30,
      minutesOfDay: 9 * 60 + 15,
    });
  });

  it("uses 00 for midnight (h23, not 24)", () => {
    const parts = getLocalWallClock(
      new Date("2026-03-02T00:05:00.000Z"),
      "UTC",
    );
    expect(parts.hour).toBe(0);
    expect(parts.minutesOfDay).toBe(5);
  });
});

describe("isInWorkingHours", () => {
  const euBiz = [
    {
      days: ["mon", "tue", "wed", "thu"] as const,
      start: "09:00",
      end: "18:00",
    },
    { days: ["fri"] as const, start: "09:00", end: "16:00" },
  ];

  it("matches normal weekday windows with inclusive start and exclusive end", () => {
    // Monday 09:00 CET = 08:00Z
    expect(
      isInWorkingHours(
        new Date("2026-03-02T08:00:00.000Z"),
        euBiz.map((w) => ({ ...w, days: [...w.days] })),
        "Europe/Paris",
      ),
    ).toBe(true);
    // Monday 18:00 CET = 17:00Z (exclusive end)
    expect(
      isInWorkingHours(
        new Date("2026-03-02T17:00:00.000Z"),
        euBiz.map((w) => ({ ...w, days: [...w.days] })),
        "Europe/Paris",
      ),
    ).toBe(false);
    // Friday 15:59 CET = 14:59Z
    expect(
      isInWorkingHours(
        new Date("2026-03-06T14:59:00.000Z"),
        euBiz.map((w) => ({ ...w, days: [...w.days] })),
        "Europe/Paris",
      ),
    ).toBe(true);
    // Friday 16:00 CET = 15:00Z
    expect(
      isInWorkingHours(
        new Date("2026-03-06T15:00:00.000Z"),
        euBiz.map((w) => ({ ...w, days: [...w.days] })),
        "Europe/Paris",
      ),
    ).toBe(false);
  });

  it("handles overnight windows across DST spring-forward using cyclic weekday math", () => {
    // Europe/Paris springs forward on Sunday 2026-03-29 at 02:00 CET -> 03:00 CEST.
    // On Sunday 05:30 CEST (03:30Z), a Saturday 22:00 -> 06:00 window MUST still match.
    // Subtracting 86_400_000ms would skip back incorrectly on 23h days near boundaries.
    const satNight = [{ days: ["sat"] as const, start: "22:00", end: "06:00" }];
    const windows = satNight.map((w) => ({ ...w, days: [...w.days] }));

    expect(
      isInWorkingHours(
        new Date("2026-03-28T21:30:00.000Z"), // Sat 22:30 CET
        windows,
        "Europe/Paris",
      ),
    ).toBe(true);
    expect(
      isInWorkingHours(
        new Date("2026-03-29T03:30:00.000Z"), // Sun 05:30 CEST (post spring-forward)
        windows,
        "Europe/Paris",
      ),
    ).toBe(true);
    expect(
      isInWorkingHours(
        new Date("2026-03-29T04:00:00.000Z"), // Sun 06:00 CEST (exclusive end)
        windows,
        "Europe/Paris",
      ),
    ).toBe(false);
    // Sunday night 22:30 CEST must NOT match a Saturday-only overnight window
    expect(
      isInWorkingHours(
        new Date("2026-03-29T20:30:00.000Z"),
        windows,
        "Europe/Paris",
      ),
    ).toBe(false);
  });

  it("handles overnight window after DST spring-forward even right after midnight (00:30 CEST)", () => {
    // Sun 2026-03-29 00:30 CET is Sat 2026-03-28 23:30Z; Sun 2026-03-29 03:30 CEST is 01:30Z.
    // With America/New_York spring-forward (2026-03-08 02:00 EST -> 03:00 EDT),
    // checking Sun 2026-03-08 05:00 EDT (09:00Z): 09:00Z - 24h is Sat 04:00 EST (matches sat),
    // whereas Mon 2026-03-09 00:30 EDT (04:30Z) - 24h is Sat 23:30 EST instead of Sun!
    // Using cyclic weekday index gives prevWeekday = "sun", so a Saturday-only window returns false.
    const satNight = [{ days: ["sat" as const], start: "22:00", end: "06:00" }];
    const windows = satNight.map((w) => ({ ...w, days: [...w.days] }));

    expect(
      isInWorkingHours(
        new Date("2026-03-09T04:30:00.000Z"), // Mon 00:30 EDT (prev local day is Sun)
        windows,
        "America/New_York",
      ),
    ).toBe(false);
  });
});

describe("getNextWorkingHoursStart and computeWaitUntilSeconds", () => {
  const weekdayBiz = [
    {
      days: ["mon", "tue", "wed", "thu", "fri"] as const,
      start: "09:00",
      end: "18:00",
    },
  ].map((w) => ({ ...w, days: [...w.days] }));

  it("returns null from computeWaitUntilSeconds when already inside a window", () => {
    expect(
      computeWaitUntilSeconds(
        new Date("2026-03-02T09:30:00.000Z"),
        weekdayBiz,
        "UTC",
        604_800,
      ),
    ).toBeNull();
  });

  it("finds next weekday start across a weekend", () => {
    // Friday 19:00 UTC -> Monday 09:00 UTC (62h = 223_200s)
    const now = new Date("2026-03-06T19:00:00.000Z");
    const next = getNextWorkingHoursStart(now, weekdayBiz, "UTC");
    expect(next.toISOString()).toBe("2026-03-09T09:00:00.000Z");
    expect(isInWorkingHours(next, weekdayBiz, "UTC")).toBe(true);
    expect(computeWaitUntilSeconds(now, weekdayBiz, "UTC", 604_800)).toBe(
      223_200,
    );
  });

  it("uses Math.ceil so sub-second remainders never wake 1s early", () => {
    // 08:59:59.200 UTC -> 09:00:00.000 UTC is 800ms -> ceil = 1s
    expect(
      computeWaitUntilSeconds(
        new Date("2026-03-02T08:59:59.200Z"),
        weekdayBiz,
        "UTC",
        604_800,
      ),
    ).toBe(1);
    // 08:59:58.100 UTC -> 09:00:00.000 UTC is 1.9s -> ceil = 2s
    expect(
      computeWaitUntilSeconds(
        new Date("2026-03-02T08:59:58.100Z"),
        weekdayBiz,
        "UTC",
        604_800,
      ),
    ).toBe(2);
  });

  it("caps wait seconds at maxWaitSeconds", () => {
    // Friday 19:00 UTC -> Monday 09:00 UTC = 223_200s, capped to 3600s
    expect(
      computeWaitUntilSeconds(
        new Date("2026-03-06T19:00:00.000Z"),
        weekdayBiz,
        "UTC",
        3600,
      ),
    ).toBe(3600);
  });

  it("shifts a nonexistent spring-forward window start forward to the first valid instant after the gap", () => {
    // Europe/Paris springs forward Sun 2026-03-29: 02:00 CET -> 03:00 CEST.
    // A window starting at 02:30 on Sun should shift forward to 03:00 CEST (01:00Z).
    const windows = [
      { days: ["sun" as const], start: "02:30", end: "05:00" },
    ].map((w) => ({ ...w, days: [...w.days] }));
    const now = new Date("2026-03-29T00:00:00.000Z"); // Sun 01:00 CET
    const next = getNextWorkingHoursStart(now, windows, "Europe/Paris");
    expect(next.toISOString()).toBe("2026-03-29T01:00:00.000Z"); // Sun 03:00 CEST
    expect(isInWorkingHours(next, windows, "Europe/Paris")).toBe(true);
  });

  it("picks the first occurrence on a fall-back ambiguous DST fold", () => {
    // Europe/Paris falls back Sun 2026-10-25: 03:00 CEST (UTC+2) -> 02:00 CET (UTC+1).
    // 02:30 occurs twice: 00:30Z (CEST) and 01:30Z (CET). Must pick 00:30Z.
    const windows = [
      { days: ["sun" as const], start: "02:30", end: "05:00" },
    ].map((w) => ({ ...w, days: [...w.days] }));
    const now = new Date("2026-10-24T23:00:00.000Z"); // Sun 01:00 CEST
    const next = getNextWorkingHoursStart(now, windows, "Europe/Paris");
    expect(next.toISOString()).toBe("2026-10-25T00:30:00.000Z");
    expect(isInWorkingHours(next, windows, "Europe/Paris")).toBe(true);
  });

  it("handles overnight windows when finding next start", () => {
    const windows = [{ days: ["sat"], start: "22:00", end: "06:00" }] as Array<{
      days: ("mon" | "tue" | "wed" | "thu" | "fri" | "sat" | "sun")[];
      start: string;
      end: string;
    }>;
    const now = new Date("2026-03-07T12:00:00.000Z"); // Saturday noon
    const next = getNextWorkingHoursStart(now, windows, "UTC");
    expect(next.toISOString()).toBe("2026-03-07T22:00:00.000Z");
    expect(isInWorkingHours(next, windows, "UTC")).toBe(true);
  });
});
