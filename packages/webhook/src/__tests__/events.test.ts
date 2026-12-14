import { describe, expect, test } from "vitest";

import {
  eventData,
  isWebhookEventType,
  parseEventData,
  subscribableEventTypes,
  subscribableEventTypeSchema,
  webhookEvents,
  webhookEventTypes,
  webhookEventTypeSchema,
} from "../events";

describe("catalog", () => {
  test("names every type resource.past_tense_verb", () => {
    for (const type of webhookEventTypes) {
      expect(type).toMatch(/^[a-z]+(_[a-z]+)*\.[a-z]+(_[a-z]+)*$/);
      expect(webhookEvents[type].description).not.toBe("");
    }
  });

  test("is the v1 list", () => {
    expect(webhookEventTypes).toEqual([
      "status_report.created",
      "status_report.updated",
      "status_report.resolved",
      "status_report.deleted",
      "maintenance.created",
      "maintenance.updated",
      "maintenance.deleted",
      "incident.created",
      "incident.updated",
      "incident.resolved",
      "incident.deleted",
      "webhook.test",
    ]);
  });

  test("every type but webhook.test is subscribable", () => {
    expect(subscribableEventTypes).toEqual(
      webhookEventTypes.filter((type) => type !== "webhook.test"),
    );
    expect(subscribableEventTypeSchema.safeParse("webhook.test").success).toBe(
      false,
    );
    expect(webhookEventTypeSchema.safeParse("webhook.test").success).toBe(true);
    expect(webhookEventTypeSchema.safeParse("monitor.created").success).toBe(
      false,
    );
  });

  test("isWebhookEventType ignores inherited keys", () => {
    expect(isWebhookEventType("incident.created")).toBe(true);
    expect(isWebhookEventType("toString")).toBe(false);
  });
});

describe("eventData", () => {
  test("writes ids as decimal strings", () => {
    expect(eventData("status_report.created", { status_report: 45 })).toEqual({
      status_report: "45",
    });
    expect(eventData("incident.resolved", { incident: 7 })).toEqual({
      incident: "7",
    });
    expect(eventData("webhook.test", {})).toEqual({});
  });

  test("rejects an id that is not a positive integer", () => {
    expect(() =>
      eventData("maintenance.updated", { maintenance: 0 }),
    ).toThrow();
    expect(() =>
      eventData("maintenance.updated", { maintenance: -1 }),
    ).toThrow();
    expect(() =>
      eventData("maintenance.updated", { maintenance: 1.5 }),
    ).toThrow();
  });

  test("rejects a key the type does not take", () => {
    expect(() =>
      eventData("maintenance.updated", {
        maintenance: 1,
        // @ts-expect-error -- not a key of maintenance data
        incident: 2,
      }),
    ).toThrow();
  });
});

describe("parseEventData", () => {
  test("checks a stored event against its type", () => {
    expect(parseEventData("incident.deleted", { incident: "3" })).toEqual({
      type: "incident.deleted",
      data: { incident: "3" },
    });
    expect(() => parseEventData("incident.deleted", { incident: 3 })).toThrow();
    expect(() =>
      parseEventData("incident.deleted", { status_report: "3" }),
    ).toThrow();
    expect(() =>
      parseEventData("incident.archived", { incident: "3" }),
    ).toThrow(/Unknown webhook event type/);
  });
});
