import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { getEventDetails, listEventsTable } from "./events";
import {
  createWebhookEndpointChanges,
  deliveryChanges,
  listWebhookDeliveriesTable,
  listWebhookEndpointsTable,
  updateWebhookEndpointChanges,
} from "./webhooks";

// safe because the mappers only read the fields each fixture sets
function asOutput<T>(value: Record<string, unknown> | undefined): T {
  return value as T;
}

function html(node: ReactNode) {
  return renderToStaticMarkup(<>{node}</>);
}

function text(node: ReactNode) {
  // repeat until stable so no tag can be left behind by a nested match
  let out = html(node);
  let previous: string;
  do {
    previous = out;
    out = out.replace(/<[^>]+>/g, "");
  } while (out !== previous);
  return out;
}

function refsOf(node: ReactNode) {
  return [
    ...html(node).matchAll(/data-slot="entity-ref"[^>]*aria-label="([^"]+)"/g),
  ].map((m) => m[1]);
}

describe("listWebhookEndpointsTable", () => {
  const table = listWebhookEndpointsTable(
    asOutput({
      items: [
        {
          id: 4,
          host: "example.com",
          eventTypes: ["status_report.created"],
          status: "disabled",
          disabledReason: "gone",
        },
      ],
    }),
  );

  it("links the host to the endpoint page", () => {
    expect(html(table.rows[0].cells.host)).toContain(
      'href="/developers/webhooks/4"',
    );
    expect(text(table.rows[0].cells.host)).toBe("example.com");
  });

  it("names the reason a disabled endpoint stopped", () => {
    expect(text(table.rows[0].cells.status)).toBe("Disabled: gone");
  });

  it("handles a missing output", () => {
    expect(listWebhookEndpointsTable(asOutput(undefined)).rows).toEqual([]);
  });
});

describe("listWebhookDeliveriesTable", () => {
  const table = listWebhookDeliveriesTable(
    asOutput({
      items: [
        {
          id: 7,
          eventType: "webhook.test",
          trigger: "test",
          status: "pending",
          attempts: 0,
          responseStatus: null,
          createdAt: "2026-12-14T10:00:00.000Z",
        },
        {
          id: 6,
          eventType: "incident.created",
          trigger: "event",
          status: "failed",
          attempts: 3,
          responseStatus: 500,
          createdAt: "2026-12-14T09:00:00.000Z",
        },
      ],
    }),
  );

  it("shows a dash, not 0, for a delivery with no response yet", () => {
    expect(text(table.rows[0].cells.http)).toBe("—");
    expect(text(table.rows[0].cells.attempts)).toBe("0");
    expect(text(table.rows[1].cells.http)).toBe("500");
  });

  it("labels the trigger", () => {
    expect(text(table.rows[0].cells.trigger)).toBe("Test");
  });
});

describe("events", () => {
  it("references the resource an event is about", () => {
    const table = listEventsTable(
      asOutput({
        items: [
          {
            id: 1,
            type: "incident.created",
            data: { incident: "12" },
            createdAt: "2026-12-14T10:00:00.000Z",
          },
        ],
        pagination: { page: 1, perPage: 50, totalSize: 1, totalPages: 1 },
      }),
    );
    expect(refsOf(table.rows[0].cells.data)).toEqual(["Incident 12"]);
  });

  it("shows None for the empty data of a test event", () => {
    const details = getEventDetails(
      asOutput({
        id: 2,
        type: "webhook.test",
        data: {},
        createdAt: "2026-12-14T10:00:00.000Z",
      }),
    );
    const about = details.sections[0]?.rows.find((r) => r.label === "About");
    expect(text(about?.value)).toBe("None");
  });
});

describe("webhook change rows", () => {
  it("drafts a create with the URL, and adds the id once created", () => {
    const input = {
      url: "https://example.com/hook",
      eventTypes: ["status_report.created" as const],
    };
    expect(createWebhookEndpointChanges(input).map((r) => r.field)).toEqual([
      "url",
      "eventTypes",
    ]);
    expect(
      createWebhookEndpointChanges(
        input,
        asOutput({ id: 3, host: "example.com" }),
      )[0],
    ).toEqual({ field: "endpointId", after: 3 });
  });

  it("lists only the fields an update sends", () => {
    expect(
      updateWebhookEndpointChanges({ endpointId: 3, status: "disabled" }),
    ).toEqual([
      { field: "endpointId", after: 3 },
      { field: "status", after: "disabled" },
    ]);
  });

  it("names the new delivery of a replay", () => {
    expect(
      deliveryChanges("deliveryId", 5, asOutput({ id: 9, status: "pending" })),
    ).toEqual([
      { field: "deliveryId", after: 5 },
      { field: "replayDeliveryId", after: 9 },
      { field: "status", after: "pending" },
    ]);
  });
});
