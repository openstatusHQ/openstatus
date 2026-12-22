import { selectNotificationSchema } from "@openstatus/db/src/schema";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { sendEscalation } from "./index";

describe("Webhook sendEscalation", () => {
  let fetchMock: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response(null, { status: 200 }));
  });

  afterEach(() => {
    fetchMock.mockRestore();
  });

  test("posts structured escalation JSON payload with custom headers", async () => {
    const notification = selectNotificationSchema.parse({
      id: 1,
      name: "Webhook",
      provider: "webhook",
      workspaceId: 1,
      createdAt: new Date(),
      updatedAt: new Date(),
      data: '{"webhook":{"endpoint":"https://example.com/hook","headers":[{"key":"X-Token","value":"abc"}]}}',
    });

    await sendEscalation({
      notification,
      runId: 42,
      nodeId: "notify-1",
      pathName: "Primary On-Call",
      stepLabel: "Page L1",
      title: "DB latency spike",
      summary: "p99 > 2s",
      message: "[critical] DB latency spike",
      severity: "critical",
      urgency: "high",
      triggeredAt: "2026-03-02T09:00:00.000Z",
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const init = fetchMock.mock.calls[0]?.[1];
    expect(init?.headers).toMatchObject({
      "Content-Type": "application/json",
      "X-Token": "abc",
    });
    const body = JSON.parse(String(init?.body));
    expect(body).toEqual({
      type: "escalation",
      runId: 42,
      nodeId: "notify-1",
      pathName: "Primary On-Call",
      stepLabel: "Page L1",
      title: "DB latency spike",
      summary: "p99 > 2s",
      message: "[critical] DB latency spike",
      severity: "critical",
      urgency: "high",
      triggeredAt: "2026-03-02T09:00:00.000Z",
    });
  });

  test("throws an error containing the HTTP status on non-2xx responses", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response("Not Found", { status: 404, statusText: "Not Found" }),
    );
    const notification = selectNotificationSchema.parse({
      id: 1,
      name: "Webhook",
      provider: "webhook",
      workspaceId: 1,
      createdAt: new Date(),
      updatedAt: new Date(),
      data: '{"webhook":{"endpoint":"https://example.com/hook","headers":[{"key":"X-Token","value":"abc"}]}}',
    });

    await expect(
      sendEscalation({
        notification,
        runId: 42,
        nodeId: "notify-1",
        pathName: "Primary On-Call",
        stepLabel: "Page L1",
        title: "DB latency spike",
        summary: "p99 > 2s",
        message: "[critical] DB latency spike",
        severity: "critical",
        urgency: "high",
        triggeredAt: "2026-03-02T09:00:00.000Z",
      }),
    ).rejects.toThrow(/404/);
  });
});
