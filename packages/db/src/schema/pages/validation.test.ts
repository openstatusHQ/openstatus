import { describe, expect, it } from "vitest";

import {
  pageConfigurationSchema,
  selectPageSchema,
  timeZoneSchema,
} from "../index";

describe("timeZoneSchema", () => {
  it("accepts IANA zone names", () => {
    for (const zone of ["UTC", "Asia/Tokyo", "Asia/Kolkata"]) {
      expect(timeZoneSchema.parse(zone)).toBe(zone);
    }
  });

  it("rejects offsets and names that are not zones", () => {
    for (const value of ["Mars/Olympus", "", "+09:00"]) {
      expect(timeZoneSchema.safeParse(value).success).toBe(false);
    }
  });
});

describe("selectPageSchema defaultTimezone", () => {
  const defaultTimezone = selectPageSchema.shape.defaultTimezone;

  it("falls back to UTC when the stored zone cannot be resolved", () => {
    expect(defaultTimezone.parse("Asia/Tokyo")).toBe("Asia/Tokyo");
    expect(defaultTimezone.parse("Mars/Olympus")).toBe("UTC");
  });
});

describe("selectPageSchema subscriptionChannels", () => {
  const channels = selectPageSchema.shape.subscriptionChannels;

  it("drops channels this release does not know", () => {
    expect(channels.parse(["email", "webhook", "rss"])).toEqual([
      "email",
      "rss",
    ]);
  });
});

describe("pageConfigurationSchema value", () => {
  const value = pageConfigurationSchema.shape.value;

  it("accepts a stored runs value", () => {
    expect(value.parse("runs")).toBe("runs");
  });

  it("reads a missing value as requests", () => {
    expect(value.parse(undefined)).toBe("requests");
    expect(value.parse(null)).toBe("requests");
  });
});
