import type { AlertSourceMapping } from "@openstatus/db/src/schema/alerts/mapping";
import { describe, expect, test } from "vitest";

import { AlertAdapterError, mapEvent } from "../index";

const base: AlertSourceMapping["fields"] = {
  dedupKey: { path: "item.id" },
  action: { value: "trigger" },
  title: { path: "item.name" },
};

describe("mapEvent", () => {
  test("iterate yields one alert per element", () => {
    const { alerts } = mapEvent({
      mapping: { iterate: "body.items", fields: base },
      body: {
        items: [
          { id: 1, name: "a" },
          { id: 2, name: "b" },
        ],
      },
      headers: {},
    });
    expect(alerts.map((a) => [a.dedupKey, a.title])).toEqual([
      ["1", "a"],
      ["2", "b"],
    ]);
  });

  test("iterate over something that is not a list throws", () => {
    expect(() =>
      mapEvent({
        mapping: { iterate: "body.items", fields: base },
        body: { items: {} },
        headers: {},
      }),
    ).toThrow(AlertAdapterError);
  });

  test("only filters the request", () => {
    const mapping: AlertSourceMapping = {
      only: { path: "headers.x-event", equals: "alert" },
      fields: { ...base, dedupKey: { value: "k" }, title: { value: "t" } },
    };
    expect(
      mapEvent({ mapping, body: {}, headers: { "x-event": "ping" } }),
    ).toEqual({ alerts: [], ignored: 1 });
    expect(
      mapEvent({ mapping, body: {}, headers: { "x-event": "alert" } }).alerts,
    ).toHaveLength(1);
  });

  test("a value mapped to ignore drops the item", () => {
    const result = mapEvent({
      mapping: {
        iterate: "body.items",
        fields: {
          ...base,
          action: {
            path: "item.state",
            map: { on: "trigger", off: "resolve", test: "ignore" },
          },
        },
      },
      body: {
        items: [
          { id: 1, name: "a", state: "on" },
          { id: 2, name: "b", state: "test" },
        ],
      },
      headers: {},
    });
    expect(result.ignored).toBe(1);
    expect(result.alerts).toHaveLength(1);
  });

  test("an unmapped or missing value falls to default", () => {
    const severity = {
      path: "item.level" as const,
      map: { p1: "critical" },
      default: "info",
    };
    const { alerts } = mapEvent({
      mapping: {
        iterate: "body.items",
        fields: {
          ...base,
          severity,
          description: { path: "item.note", default: "none" },
        },
      },
      body: {
        items: [
          { id: 1, name: "a", level: "p1" },
          { id: 2, name: "b", level: "p9", note: "" },
        ],
      },
      headers: {},
    });
    expect(alerts.map((a) => [a.severity, a.description])).toEqual([
      ["critical", "none"],
      ["info", "none"],
    ]);
  });

  test("template substitutes paths and leaves missing ones empty", () => {
    const { alerts } = mapEvent({
      mapping: {
        fields: {
          ...base,
          dedupKey: { template: "{{ body.host }}-{{body.check}}" },
          title: {
            template: "{{ body.check }} on {{ body.host }}{{ body.nope }}",
          },
        },
      },
      body: { host: "db-2", check: "lag" },
      headers: {},
    });
    expect(alerts[0]).toMatchObject({
      dedupKey: "db-2-lag",
      title: "lag on db-2",
    });
  });

  test("template substitutes scalars only, each cut to 1000 characters", () => {
    const { alerts } = mapEvent({
      mapping: {
        fields: {
          ...base,
          dedupKey: { template: "{{ body.id }}" },
          title: { template: "[{{ body.tags }}][{{ body.list }}]" },
          description: { template: "{{ body.long }}" },
        },
      },
      body: { id: "x", tags: { a: 1 }, list: [1], long: "y".repeat(2000) },
      headers: {},
    });
    expect(alerts[0]?.title).toBe("[][]");
    expect(alerts[0]?.description).toHaveLength(1000);
  });

  test("a mapped long title or description is cut, a bad link dropped", () => {
    const { alerts } = mapEvent({
      mapping: {
        iterate: "body.items",
        fields: {
          ...base,
          description: { path: "item.note" },
          sourceUrl: { path: "item.url" },
        },
      },
      body: {
        items: [
          {
            id: 1,
            name: "n".repeat(300),
            note: "d".repeat(5000),
            url: "javascript:alert(1)",
          },
          { id: 2, name: "b", url: "https://sentry.io/issues/1" },
        ],
      },
      headers: {},
    });
    expect(alerts[0]?.title).toHaveLength(256);
    expect(alerts[0]?.description).toHaveLength(4000);
    expect(alerts[0]?.sourceUrl).toBeUndefined();
    expect(alerts[1]?.sourceUrl).toBe("https://sentry.io/issues/1");
  });

  test("past 100 items, the first 100 map and the rest count as ignored", () => {
    const items = (n: number) =>
      Array.from({ length: n }, (_, i) => ({ id: i, name: "a" }));
    const mapping = { iterate: "body.items", fields: base };
    expect(
      mapEvent({ mapping, body: { items: items(100) }, headers: {} }),
    ).toMatchObject({ alerts: { length: 100 }, ignored: 0 });
    const over = mapEvent({
      mapping,
      body: { items: items(103) },
      headers: {},
    });
    expect(over.alerts).toHaveLength(100);
    expect(over.alerts.at(-1)?.dedupKey).toBe("99");
    expect(over.ignored).toBe(3);
  });

  test("a header path matches whatever case the mapping spells it in", () => {
    const { alerts } = mapEvent({
      mapping: {
        fields: {
          ...base,
          dedupKey: { path: "headers.X-Alert-Id" },
          title: { value: "t" },
        },
      },
      body: {},
      headers: { "x-alert-id": "abc" },
    });
    expect(alerts[0]?.dedupKey).toBe("abc");
  });

  test("labels are cut to the bounds", () => {
    const tags = Object.fromEntries([
      ["k".repeat(101), "dropped"],
      ["long", "v".repeat(2000)],
      ...Array.from({ length: 60 }, (_, i) => [`k${i}`, "v"]),
    ]);
    const { alerts } = mapEvent({
      mapping: {
        fields: {
          ...base,
          dedupKey: { value: "k" },
          title: { value: "t" },
          labels: { path: "body.tags" },
        },
      },
      body: { tags },
      headers: {},
    });
    const labels = alerts[0]?.labels ?? {};
    expect(Object.keys(labels)).toHaveLength(50);
    expect(labels).not.toHaveProperty("k".repeat(101));
    expect(labels.long).toHaveLength(1000);
  });

  test("labels become strings", () => {
    const { alerts } = mapEvent({
      mapping: {
        fields: {
          ...base,
          dedupKey: { value: "k" },
          title: { value: "t" },
          labels: { path: "body.tags" },
        },
      },
      body: { tags: { port: 5432, primary: false, gone: null } },
      headers: {},
    });
    expect(alerts[0]?.labels).toEqual({ port: "5432", primary: "false" });
  });

  test("a validation failure names the field", () => {
    expect(() =>
      mapEvent({
        mapping: { iterate: "body.items", fields: base },
        body: { items: [{ id: 1 }] },
        headers: {},
      }),
    ).toThrow("body.items.0.title");
  });
});
