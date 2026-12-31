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
  test("names every type resource.verb in snake_case, with a description", () => {
    for (const type of webhookEventTypes) {
      expect(type).toMatch(/^[a-z]+(_[a-z]+)*\.[a-z]+(_[a-z]+)*$/);
      expect(webhookEvents[type].description).not.toBe("");
    }
  });

  test("is the full list", () => {
    expect(webhookEventTypes).toEqual([
      "status_report.created",
      "status_report.updated",
      "status_report.deleted",
      "status_report_update.created",
      "status_report_update.updated",
      "status_report_update.deleted",
      "maintenance.created",
      "maintenance.updated",
      "maintenance.deleted",
      "maintenance_update.created",
      "maintenance_update.updated",
      "maintenance_update.deleted",
      "incident.created",
      "incident.updated",
      "incident.deleted",
      "monitor.created",
      "monitor.updated",
      "monitor.deleted",
      "status_page.created",
      "status_page.updated",
      "status_page.deleted",
      "page_component.created",
      "page_component.updated",
      "page_component.deleted",
      "notification.created",
      "notification.updated",
      "notification.deleted",
      "private_location.created",
      "private_location.updated",
      "private_location.deleted",
      "draft.created",
      "draft.updated",
      "draft.deleted",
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
    expect(webhookEventTypeSchema.safeParse("monitor.resolved").success).toBe(
      false,
    );
  });

  test("every family has created, updated and deleted; data names the resource, and an update its parent too", () => {
    const families = new Map<string, string[]>();
    for (const type of subscribableEventTypes) {
      const [resource = "", verb = ""] = type.split(".");
      families.set(resource, [...(families.get(resource) ?? []), verb]);
      const parent = resource.endsWith("_update")
        ? [resource.slice(0, -"_update".length)]
        : [];
      expect(Object.keys(webhookEvents[type].data.shape)).toEqual([
        resource,
        ...parent,
      ]);
    }
    for (const verbs of families.values()) {
      expect(verbs).toEqual(["created", "updated", "deleted"]);
    }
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
    expect(eventData("incident.updated", { incident: 7 })).toEqual({
      incident: "7",
    });
    expect(eventData("status_page.deleted", { status_page: 2 })).toEqual({
      status_page: "2",
    });
    expect(eventData("page_component.created", { page_component: 12 })).toEqual(
      { page_component: "12" },
    );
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
