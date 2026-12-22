import { selectNotificationSchema } from "@openstatus/db/src/schema";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { sendEscalation } from "./index";

describe("ntfy sendEscalation", () => {
  let fetchMock: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response(null, { status: 200 }));
  });

  afterEach(() => {
    fetchMock.mockRestore();
  });

  test("posts escalation with Title and Priority headers", async () => {
    const notification = selectNotificationSchema.parse({
      id: 1,
      name: "ntfy",
      provider: "ntfy",
      workspaceId: 1,
      createdAt: new Date(),
      updatedAt: new Date(),
      data: '{"ntfy":{"topic":"ops-alerts","serverUrl":"https://ntfy.sh","token":"tk_123"}}',
    });

    await sendEscalation({
      notification,
      runId: 42,
      nodeId: "notify-1",
      pathName: "Primary On-Call",
      title: "DB latency spike",
      message: "[critical] DB latency spike",
      severity: "critical",
      urgency: "high",
      triggeredAt: "2026-03-02T09:00:00.000Z",
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const init = fetchMock.mock.calls[0]?.[1];
    expect(init?.headers).toMatchObject({
      Title: "DB latency spike",
      Priority: "high",
      Authorization: "Bearer tk_123",
    });
  });

  test("sanitizes emoji and newlines in Title header while keeping full title in body", async () => {
    const notification = selectNotificationSchema.parse({
      id: 1,
      name: "ntfy",
      provider: "ntfy",
      workspaceId: 1,
      createdAt: new Date(),
      updatedAt: new Date(),
      data: '{"ntfy":{"topic":"ops-alerts","serverUrl":"https://ntfy.sh"}}',
    });

    await sendEscalation({
      notification,
      runId: 42,
      nodeId: "notify-1",
      pathName: "Primary On-Call",
      title: "🚨 DB down\nEU-West — p99 spike",
      message: "Check primary",
      severity: "critical",
      urgency: "high",
      triggeredAt: "2026-03-02T09:00:00.000Z",
    });

    const init = fetchMock.mock.calls[0]?.[1];
    expect(init?.headers).toMatchObject({
      Title: "DB down EU-West  p99 spike",
    });
    expect(String(init?.body)).toContain("🚨 DB down\nEU-West — p99 spike");
  });

  test("throws an error containing the HTTP status on non-2xx responses", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response("Not Found", { status: 404, statusText: "Not Found" }),
    );
    const notification = selectNotificationSchema.parse({
      id: 1,
      name: "ntfy",
      provider: "ntfy",
      workspaceId: 1,
      createdAt: new Date(),
      updatedAt: new Date(),
      data: '{"ntfy":{"topic":"ops-alerts","serverUrl":"https://ntfy.sh"}}',
    });

    await expect(
      sendEscalation({
        notification,
        runId: 42,
        nodeId: "notify-1",
        pathName: "Primary On-Call",
        title: "DB latency spike",
        message: "[critical] DB latency spike",
        severity: "critical",
        urgency: "high",
        triggeredAt: "2026-03-02T09:00:00.000Z",
      }),
    ).rejects.toThrow(/404/);
  });
});
