import { describe, expect, test } from "vitest";

import { alertSourceMappingSchema } from "./mapping";
import { alertSourceVerifySchema, nativeAlertSchema } from "./validation";

const trigger = { action: "trigger", dedupKey: "k", title: "t" };

describe("nativeAlertSchema", () => {
  test("bounds the description", () => {
    expect(
      nativeAlertSchema.safeParse({ ...trigger, description: "x".repeat(4000) })
        .success,
    ).toBe(true);
    expect(
      nativeAlertSchema.safeParse({ ...trigger, description: "x".repeat(4001) })
        .success,
    ).toBe(false);
  });

  test("takes an http or https source URL only", () => {
    const parses = (sourceUrl: string) =>
      nativeAlertSchema.safeParse({ ...trigger, sourceUrl }).success;
    expect(parses("https://grafana.example.com/alert/1")).toBe(true);
    expect(parses("http://localhost:9093/#/alerts")).toBe(true);
    expect(parses("ftp://example.com/x")).toBe(false);
    expect(parses("javascript:alert(1)")).toBe(false);
    expect(parses(`https://example.com/${"a".repeat(2048)}`)).toBe(false);
  });

  test("bounds labels", () => {
    const parses = (labels: Record<string, string>) =>
      nativeAlertSchema.safeParse({ ...trigger, labels }).success;
    const many = (n: number) =>
      Object.fromEntries(Array.from({ length: n }, (_, i) => [`k${i}`, "v"]));
    expect(parses(many(50))).toBe(true);
    expect(parses(many(51))).toBe(false);
    expect(parses({ ["k".repeat(101)]: "v" })).toBe(false);
    expect(parses({ k: "v".repeat(1001) })).toBe(false);
  });
});

describe("alertSourceVerifySchema", () => {
  test("a header name is a plain token", () => {
    const parses = (header: string) =>
      alertSourceVerifySchema.safeParse({ mode: "header", header }).success;
    expect(parses("X-Grafana-Alerting-Signature")).toBe(true);
    expect(parses("x-sig: 1")).toBe(false);
    expect(parses("x\nsig")).toBe(false);
    expect(parses("")).toBe(false);
    expect(parses("x".repeat(65))).toBe(false);
  });

  test("a prefix has no shell metacharacters", () => {
    const parses = (prefix: string) =>
      alertSourceVerifySchema.safeParse({ mode: "hmac", header: "x", prefix })
        .success;
    expect(parses("sha256=")).toBe(true);
    expect(parses("Bearer ")).toBe(true);
    for (const bad of ['a"b', "$(id)", "`id`", "a\\b", "x".repeat(33)]) {
      expect(parses(bad)).toBe(false);
    }
  });
});

describe("alertSourceMappingSchema", () => {
  test("bounds a template", () => {
    const parses = (template: string) =>
      alertSourceMappingSchema.safeParse({
        fields: {
          dedupKey: { value: "k" },
          action: { value: "trigger" },
          title: { template },
        },
      }).success;
    expect(parses("x".repeat(1000))).toBe(true);
    expect(parses("x".repeat(1001))).toBe(false);
  });
});
