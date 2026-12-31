import { subscribableEventTypes } from "@openstatus/webhook";
import { describe, expect, it } from "vitest";

import {
  endpointHost,
  eventTypeOptions,
  httpStatusVariant,
  latestDelivery,
  previousSecretExpiry,
  summarizeEventTypes,
} from "./webhooks.client";

describe("eventTypeOptions", () => {
  it("groups every subscribable type under a labelled resource", () => {
    expect(eventTypeOptions.map((group) => group.label)).toEqual([
      "Status reports",
      "Status report updates",
      "Maintenances",
      "Maintenance updates",
      "Incidents",
      "Monitors",
      "Status pages",
      "Page components",
      "Notification channels",
      "Private locations",
      "Drafts",
    ]);
    expect(
      eventTypeOptions.flatMap((group) =>
        (group.children ?? []).map((child) => child.id),
      ),
    ).toEqual(subscribableEventTypes);
  });
});

describe("latestDelivery", () => {
  const pending = { status: "pending" as const, attempts: 1 };

  it("keeps the list row when there is no detail", () => {
    expect(latestDelivery(pending, undefined)).toBe(pending);
  });

  it("takes the read with more attempts, whichever cache it is in", () => {
    const retried = { status: "pending" as const, attempts: 2 };
    expect(latestDelivery(pending, retried)).toBe(retried);
    expect(latestDelivery(retried, pending)).toBe(retried);
  });

  it("takes the settled read on equal attempts", () => {
    const failed = { status: "failed" as const, attempts: 1 };
    expect(latestDelivery(pending, failed)).toBe(failed);
    expect(latestDelivery(failed, pending)).toBe(failed);
  });
});

describe("httpStatusVariant", () => {
  it("maps no response, 2xx and the rest", () => {
    expect(httpStatusVariant(null)).toBe("muted");
    expect(httpStatusVariant(204)).toBe("success");
    expect(httpStatusVariant(301)).toBe("destructive");
    expect(httpStatusVariant(500)).toBe("destructive");
  });
});

describe("endpointHost", () => {
  it("drops the path and query, keeps the port", () => {
    expect(endpointHost("https://hooks.example.com:8443/in?token=abc")).toBe(
      "hooks.example.com:8443",
    );
  });

  it("falls back to the input when it does not parse", () => {
    expect(endpointHost("not a url")).toBe("not a url");
  });
});

describe("previousSecretExpiry", () => {
  const now = new Date("2026-12-14T10:00:00.000Z");

  it("is the expiry while the window is open", () => {
    const expiresAt = new Date("2026-12-15T09:00:00.000Z");
    expect(
      previousSecretExpiry({ previousSecretExpiresAt: expiresAt }, now),
    ).toBe(expiresAt);
  });

  it("is null once it passed or when never rotated", () => {
    expect(
      previousSecretExpiry(
        { previousSecretExpiresAt: new Date("2026-12-14T09:00:00.000Z") },
        now,
      ),
    ).toBeNull();
    expect(
      previousSecretExpiry({ previousSecretExpiresAt: null }, now),
    ).toBeNull();
  });
});

describe("summarizeEventTypes", () => {
  it("is one entry for the whole catalog", () => {
    expect(summarizeEventTypes(subscribableEventTypes)).toEqual([
      { label: "All events", types: subscribableEventTypes },
    ]);
  });

  it("collapses a resource only when every one of its types is there", () => {
    expect(
      summarizeEventTypes([
        "incident.created",
        "status_report.deleted",
        "status_report.created",
        "status_report.updated",
      ]).map((item) => item.label),
    ).toEqual(["status_report.*", "incident.created"]);
  });

  it("keeps a type the catalog does not know, and does not call that all", () => {
    expect(
      summarizeEventTypes([...subscribableEventTypes, "legacy.thing"]).map(
        (item) => item.label,
      ),
    ).toEqual([
      ...eventTypeOptions.map((group) => `${group.id}.*`),
      "legacy.thing",
    ]);
  });

  it("is empty for no types", () => {
    expect(summarizeEventTypes([])).toEqual([]);
  });
});
