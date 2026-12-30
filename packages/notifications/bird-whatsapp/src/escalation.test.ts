import { selectNotificationSchema } from "@openstatus/db/src/schema";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { sendEscalation } from "./index";

describe("Bird WhatsApp sendEscalation", () => {
  let fetchMock: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response(null, { status: 200 }));
  });

  afterEach(() => {
    fetchMock.mockRestore();
  });

  test("posts escalation WhatsApp template message without a monitor", async () => {
    const notification = selectNotificationSchema.parse({
      id: 1,
      name: "WhatsApp",
      provider: "whatsapp",
      workspaceId: 1,
      createdAt: new Date(),
      updatedAt: new Date(),
      data: '{"whatsapp":"+15551234567"}',
    });

    await sendEscalation({
      notification,
      runId: 42,
      nodeId: "notify-1",
      pathName: "Primary On-Call",
      title: "DB latency spike",
      message: "p99 > 2s",
      severity: "critical",
      urgency: "high",
      triggeredAt: "2026-03-02T09:00:00.000Z",
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const body = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body));
    expect(body.messageRequests[0].template.parameters[0].value).toBe(
      "DB latency spike — p99 > 2s",
    );
  });

  test("throws an error containing the HTTP status on non-2xx responses", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response("Not Found", { status: 404, statusText: "Not Found" }),
    );
    const notification = selectNotificationSchema.parse({
      id: 1,
      name: "WhatsApp",
      provider: "whatsapp",
      workspaceId: 1,
      createdAt: new Date(),
      updatedAt: new Date(),
      data: '{"whatsapp":"+15551234567"}',
    });

    await expect(
      sendEscalation({
        notification,
        runId: 42,
        nodeId: "notify-1",
        pathName: "Primary On-Call",
        title: "DB latency spike",
        message: "p99 > 2s",
        severity: "critical",
        urgency: "high",
        triggeredAt: "2026-03-02T09:00:00.000Z",
      }),
    ).rejects.toThrow(/404/);
  });
});
