import { describe, expect, test } from "vitest";

import {
  monitorsReferencing,
  variableUsageDescription,
} from "./environment-variable-usage";

const monitors = [
  { id: 1, name: "Url", url: "{{BASE_URL}}/health" },
  {
    id: 2,
    name: "Header",
    url: "https://example.com",
    headers: [{ key: "Authorization", value: "Bearer {{API_TOKEN}}" }],
  },
  {
    id: 3,
    name: "Body",
    url: "https://example.com",
    body: '{"t":"{{API_TOKEN}}"}',
  },
  {
    id: 4,
    name: "Otel",
    url: "https://example.com",
    otelHeaders: [{ key: "x-key", value: "{{API_TOKEN}}" }],
  },
  {
    id: 5,
    name: "Not a reference",
    url: "https://example.com/{{ API_TOKEN }}",
    headers: [{ key: "{{API_TOKEN}}", value: "API_TOKEN" }],
    body: "{{API_TOKEN_2}}",
  },
];

describe("monitorsReferencing", () => {
  test("finds a key in the url, header values, body and OTel header values", () => {
    expect(monitorsReferencing(monitors, "API_TOKEN").map((m) => m.id)).toEqual(
      [2, 3, 4],
    );
    expect(monitorsReferencing(monitors, "BASE_URL").map((m) => m.id)).toEqual([
      1,
    ]);
  });

  test("a spaced form, a header name and a longer key are not a reference", () => {
    expect(monitorsReferencing([monitors[4]], "API_TOKEN")).toEqual([]);
  });
});

describe("variableUsageDescription", () => {
  test("is generic while the monitors load", () => {
    expect(variableUsageDescription("K", undefined)).toBe(
      "Monitors that still reference {{K}} send it as written from their next run.",
    );
  });

  test("says when no monitor uses the key", () => {
    expect(variableUsageDescription("K", [])).toBe(
      "No monitor references {{K}}.",
    );
  });

  test("names one monitor", () => {
    expect(variableUsageDescription("K", [{ name: "A" }])).toBe(
      "Used by 1 monitor: A. From the next run it sends {{K}} as written.",
    );
  });

  test("names three and counts the rest", () => {
    const five = ["A", "B", "C", "D", "E"].map((name) => ({ name }));
    expect(variableUsageDescription("K", five)).toBe(
      "Used by 5 monitors: A, B, C and 2 more. From the next run they send {{K}} as written.",
    );
  });
});
