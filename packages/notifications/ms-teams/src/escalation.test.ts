import { selectNotificationSchema } from "@openstatus/db/src/schema";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { sendEscalation } from "./index";

describe("MS Teams sendEscalation", () => {
  let fetchMock: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response(null, { status: 200 }));
  });

  afterEach(() => {
    fetchMock.mockRestore();
  });

  test("posts adaptive card without a monitor", async () => {
    const notification = selectNotificationSchema.parse({
      id: 1,
      name: "Teams",
      provider: "ms-teams",
      workspaceId: 1,
      createdAt: new Date(),
      updatedAt: new Date(),
      data: '{"ms-teams":{"webhookUrl":"https://example.webhook.office.com/webhookb2/test"}}',
    });

    await sendEscalation({
      notification,
      runId: 42,
      nodeId: "notify-1",
      pathName: "Primary On-Call",
      stepLabel: "Page L1",
      title: "DB latency spike",
      message: "[critical] DB latency spike",
      severity: "critical",
      urgency: "high",
      triggeredAt: "2026-03-02T09:00:00.000Z",
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const body = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body));
    expect(body.attachments[0].content.type).toBe("AdaptiveCard");
    expect(body.attachments[0].content.body[0].text).toBe("DB latency spike");
  });

  test("throws an error containing the HTTP status on non-2xx responses", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response("Not Found", { status: 404, statusText: "Not Found" }),
    );
    const notification = selectNotificationSchema.parse({
      id: 1,
      name: "Teams",
      provider: "ms-teams",
      workspaceId: 1,
      createdAt: new Date(),
      updatedAt: new Date(),
      data: '{"ms-teams":{"webhookUrl":"https://example.webhook.office.com/webhookb2/test"}}',
    });

    await expect(
      sendEscalation({
        notification,
        runId: 42,
        nodeId: "notify-1",
        pathName: "Primary On-Call",
        stepLabel: "Page L1",
        title: "DB latency spike",
        message: "[critical] DB latency spike",
        severity: "critical",
        urgency: "high",
        triggeredAt: "2026-03-02T09:00:00.000Z",
      }),
    ).rejects.toThrow(/404/);
  });
});
