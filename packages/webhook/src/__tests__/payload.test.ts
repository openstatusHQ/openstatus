import { describe, expect, test } from "vitest";

import { parseEventData } from "../events";
import { buildPayload } from "../payload";

const createdAt = new Date("2026-12-14T10:30:00.000Z");

describe("buildPayload", () => {
  test("is the contract's body, byte for byte", () => {
    expect(
      buildPayload({
        id: 123,
        type: "status_report.created",
        data: { status_report: "45" },
        createdAt,
      }),
    ).toBe(
      '{"id":"123","type":"status_report.created","timestamp":"2026-12-14T10:30:00.000Z","data":{"status_report":"45"}}',
    );
  });

  test("a test event has empty data", () => {
    expect(
      buildPayload({ id: 9, type: "webhook.test", data: {}, createdAt }),
    ).toBe(
      '{"id":"9","type":"webhook.test","timestamp":"2026-12-14T10:30:00.000Z","data":{}}',
    );
  });

  test("parses back, with data that matches its type", () => {
    const body = JSON.parse(
      buildPayload({
        id: 1,
        type: "incident.updated",
        data: { incident: "2" },
        createdAt,
      }),
    );
    expect(body).toEqual({
      id: "1",
      type: "incident.updated",
      timestamp: "2026-12-14T10:30:00.000Z",
      data: { incident: "2" },
    });
    expect(parseEventData(body.type, body.data)).toEqual({
      type: "incident.updated",
      data: { incident: "2" },
    });
  });

  test("throws on a type or data outside the catalog", () => {
    expect(() =>
      buildPayload({ id: 1, type: "monitor.created", data: {}, createdAt }),
    ).toThrow();
    expect(() =>
      buildPayload({
        id: 1,
        type: "incident.updated",
        data: { incident: "2", title: "Outage" },
        createdAt,
      }),
    ).toThrow();
  });
});
