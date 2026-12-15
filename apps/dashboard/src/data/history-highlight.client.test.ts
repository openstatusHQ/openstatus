import { describe, expect, it } from "vitest";

import { thresholdNote, thresholdTone } from "./history-highlight.client";

describe("thresholdNote", () => {
  it("says in words what the tone says in color", () => {
    expect(thresholdNote(99.8, 99.9)).toBe("below 99.9%");
    expect(thresholdNote(99.9, 99.9)).toBe("at or above 99.9%");
    expect(thresholdNote(100, 99.9)).toBe("at or above 99.9%");
  });

  it("is silent without a value or a threshold, like the tone", () => {
    expect(thresholdNote(null, 99.9)).toBeUndefined();
    expect(thresholdNote(undefined, 99.9)).toBeUndefined();
    expect(thresholdNote(99.8, null)).toBeUndefined();
    expect(thresholdTone(null, 99.9)).toBe("faint");
    expect(thresholdTone(99.8, null)).toBe("foreground");
  });
});
