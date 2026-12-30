import { describe, expect, test } from "vitest";

import { AlertAdapterError, decodeBody } from "../index";

describe("decodeBody", () => {
  test("json", () => {
    expect(decodeBody("json", '{"a":1}')).toEqual({ a: 1 });
    expect(() => decodeBody("json", "{")).toThrow(AlertAdapterError);
  });

  test("form", () => {
    expect(decodeBody("form", "state=alerting&check=db+lag")).toEqual({
      state: "alerting",
      check: "db lag",
    });
  });
});
