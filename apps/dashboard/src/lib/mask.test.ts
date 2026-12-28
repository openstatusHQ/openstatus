import { describe, expect, it } from "vitest";

import { MASK, maskValue } from "./mask";

const TOKEN = "example_token_51NzQx8KfXo2yWvR4mT7pL9";

describe("maskValue", () => {
  it("masks the whole value by default", () => {
    expect(maskValue(TOKEN)).toBe(MASK);
    expect(maskValue(TOKEN, { visible: "none" })).toBe(MASK);
  });

  it("keeps the first or last characters", () => {
    expect(maskValue(TOKEN, { visible: "start" })).toBe(`exam${MASK}`);
    expect(maskValue(TOKEN, { visible: "end" })).toBe(`${MASK}7pL9`);
    expect(maskValue(TOKEN, { visible: "end", count: 2 })).toBe(`${MASK}L9`);
  });

  it("does not reveal the length", () => {
    const short = maskValue("a".repeat(12), { visible: "end" });
    const long = maskValue("a".repeat(500), { visible: "end" });
    expect(short).toBe(long);
    expect(maskValue("")).toBe(MASK);
  });

  it("masks a short value whole whatever is visible", () => {
    expect(maskValue("secret", { visible: "end" })).toBe(MASK);
    expect(maskValue("abcdefghijk", { visible: "start" })).toBe(MASK);
    expect(maskValue("abcdefghijkl", { visible: "start" })).toBe(`abcd${MASK}`);
    expect(maskValue("abc", { visible: "end", count: 4 })).toBe(MASK);
  });

  it("reads a multi-line value as one line", () => {
    const pem =
      "-----BEGIN CERTIFICATE-----\nMIIBszCCAVmgAwIBAgIU\n-----END CERTIFICATE-----\n";
    expect(maskValue(pem, { visible: "start" })).toBe(`----${MASK}`);
    expect(maskValue("ab\ncd\nef\ngh\nij\nkl", { visible: "end" })).toBe(
      `${MASK}j kl`,
    );
  });

  it("does not split a character outside the basic plane", () => {
    expect(maskValue("token-value-🔑🔐", { visible: "end", count: 2 })).toBe(
      `${MASK}🔑🔐`,
    );
    expect(maskValue("ééééééééééééé", { visible: "start" })).toBe(
      `éééé${MASK}`,
    );
  });
});
