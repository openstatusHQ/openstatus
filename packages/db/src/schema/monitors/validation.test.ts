import { describe, expect, it } from "vitest";

import { selectMonitorSchema } from "../index";

const regions = selectMonitorSchema.shape.regions;

describe("selectMonitorSchema regions", () => {
  it("reads each stored region once, in first-seen order", () => {
    expect(regions.parse("fra,ams,fra,ams,iad")).toEqual(["fra", "ams", "iad"]);
  });

  it("reads no regions from an empty column", () => {
    expect(regions.parse("")).toEqual([]);
  });
});

describe("selectMonitorSchema headers and body", () => {
  it("fails safeParse on malformed headers JSON without throwing", () => {
    expect(
      selectMonitorSchema.shape.headers.safeParse("{bad-json").success,
    ).toBe(false);
    expect(
      selectMonitorSchema.shape.otelHeaders.safeParse("{bad-json").success,
    ).toBe(false);
  });

  it("coerces null and undefined body to empty string", () => {
    expect(selectMonitorSchema.shape.body.parse(null)).toBe("");
    expect(selectMonitorSchema.shape.body.parse(undefined)).toBe("");
  });
});
