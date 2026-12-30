import { describe, expect, it } from "vitest";

import { SHARE_SIZES } from "@/lib/share/options";

import { shareCardSize } from "./card";

// padding 2 × 56, header 92, footer 44, two gaps of 32
const FRAME = 312;
// one row of figures and the gap under it
const FIGURES = 118 + 32;
const figures = [{ label: "Uptime", value: "100%" }];

describe("shareCardSize", () => {
  it("is the picked size unless full length is asked for", () => {
    expect(shareCardSize({ plotHeight: 2000 }, { size: "square" })).toEqual({
      width: SHARE_SIZES.square.width,
      height: SHARE_SIZES.square.height,
    });
  });

  it("falls back to the picked size without a plot height", () => {
    expect(shareCardSize({}, { size: "landscape", full: true })).toEqual({
      width: SHARE_SIZES.landscape.width,
      height: SHARE_SIZES.landscape.height,
    });
  });

  it("grows the frame around the plot at full length", () => {
    expect(
      shareCardSize({ plotHeight: 2000 }, { size: "landscape", full: true }),
    ).toEqual({ width: 1200, height: FRAME + 2000 });
    expect(
      shareCardSize(
        { figures, plotHeight: 2000 },
        { size: "landscape", full: true },
      ).height,
    ).toBe(FRAME + FIGURES + 2000);
  });

  it("stops growing at the cap", () => {
    expect(
      shareCardSize({ plotHeight: 50_000 }, { size: "landscape", full: true })
        .height,
    ).toBe(FRAME + 6000);
  });
});
