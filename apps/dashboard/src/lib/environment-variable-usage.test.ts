import { describe, expect, test } from "vitest";

import {
  checkVariableValue,
  monitorsReferencing,
  usedBySentence,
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

describe("usedBySentence", () => {
  test("is null when no monitor uses the key", () => {
    expect(usedBySentence([])).toBeNull();
  });

  test("names the monitors", () => {
    expect(usedBySentence([{ name: "API" }, { name: "Website" }])).toBe(
      "Used by 2 monitors: API, Website.",
    );
  });
});

describe("checkVariableValue", () => {
  const http = (id: number, url: string, extra = {}) => ({
    id,
    name: `M${id}`,
    jobType: "http",
    url,
    ...extra,
  });
  const ids = (list: { id: number }[]) => list.map((m) => m.id);
  const stored = [{ key: "BASE_URL", value: "https://old.example.com" }];

  test("a value that makes the URL valid flags nothing", () => {
    const result = checkVariableValue(
      [http(1, "{{BASE_URL}}/health")],
      "BASE_URL",
      "https://api.example.com",
      stored,
    );
    expect(ids(result.usedBy)).toEqual([1]);
    expect(result.invalidUrl).toEqual([]);
    expect(result.privateUrl).toEqual([]);
  });

  test("a value that is not a URL makes the URL invalid", () => {
    const result = checkVariableValue(
      [http(1, "{{BASE_URL}}/health")],
      "BASE_URL",
      "not a url",
      stored,
    );
    expect(ids(result.invalidUrl)).toEqual([1]);
    expect(result.privateUrl).toEqual([]);
  });

  test("a loopback address or localhost is private", () => {
    for (const value of ["http://127.0.0.1", "http://localhost:3000"]) {
      const result = checkVariableValue(
        [http(1, "{{BASE_URL}}/health")],
        "BASE_URL",
        value,
        stored,
      );
      expect(ids(result.privateUrl)).toEqual([1]);
      expect(result.invalidUrl).toEqual([]);
    }
    const host = checkVariableValue(
      [http(1, "https://{{HOST}}/health")],
      "HOST",
      "localhost",
      [],
    );
    expect(ids(host.privateUrl)).toEqual([1]);
  });

  test("a key in a header or body is used but its URL is not checked", () => {
    const result = checkVariableValue(
      [
        http(1, "https://example.com", {
          headers: [{ key: "Authorization", value: "{{TOKEN}}" }],
        }),
        http(2, "https://example.com", { body: "{{TOKEN}}" }),
      ],
      "TOKEN",
      "http://127.0.0.1",
      [],
    );
    expect(ids(result.usedBy)).toEqual([1, 2]);
    expect(result.invalidUrl).toEqual([]);
    expect(result.privateUrl).toEqual([]);
  });

  test("a key in the query string of a literal host is fine", () => {
    const result = checkVariableValue(
      [http(1, "https://example.com/health?token={{TOKEN}}")],
      "TOKEN",
      "not a url",
      [],
    );
    expect(result.invalidUrl).toEqual([]);
    expect(result.privateUrl).toEqual([]);
  });

  test("other keys resolve to their stored values, an unknown one skips the check", () => {
    const monitors = [
      http(1, "{{BASE_URL}}/{{PATH}}"),
      http(2, "{{BASE_URL}}/{{MISSING}}"),
    ];
    const result = checkVariableValue(monitors, "PATH", "health", stored);
    expect(ids(result.usedBy)).toEqual([1]);
    expect(result.invalidUrl).toEqual([]);

    const broken = checkVariableValue(monitors, "BASE_URL", "nope", [
      ...stored,
      { key: "PATH", value: "health" },
    ]);
    expect(ids(broken.invalidUrl)).toEqual([1]);
  });

  test("only http monitors' URLs are checked", () => {
    const result = checkVariableValue(
      [
        { id: 1, name: "Tcp", jobType: "tcp", url: "{{HOST}}:443" },
        { id: 2, name: "Dns", jobType: "dns", url: "{{HOST}}" },
      ],
      "HOST",
      "127.0.0.1",
      [],
    );
    expect(ids(result.usedBy)).toEqual([1, 2]);
    expect(result.invalidUrl).toEqual([]);
    expect(result.privateUrl).toEqual([]);
  });

  test("an empty value flags nothing", () => {
    const result = checkVariableValue(
      [http(1, "{{BASE_URL}}/health")],
      "BASE_URL",
      "",
      stored,
    );
    expect(ids(result.usedBy)).toEqual([1]);
    expect(result.invalidUrl).toEqual([]);
  });

  test("an inactive monitor is still used", () => {
    const result = checkVariableValue(
      [http(1, "{{BASE_URL}}/health", { active: false })],
      "BASE_URL",
      "not a url",
      stored,
    );
    expect(ids(result.usedBy)).toEqual([1]);
    expect(ids(result.invalidUrl)).toEqual([1]);
  });
});
