import { selectNotificationSchema } from "@openstatus/db/src/schema";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { sendEscalation } from "./index";

describe("Discord sendEscalation", () => {
  let fetchMock: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response(null, { status: 200 }));
  });

  afterEach(() => {
    fetchMock.mockRestore();
  });

  test("posts monitor-free escalation embed", async () => {
    const notification = selectNotificationSchema.parse({
      id: 1,
      name: "Discord",
      provider: "discord",
      workspaceId: 1,
      createdAt: new Date(),
      updatedAt: new Date(),
      data: '{"discord":"https://discord.com/api/webhooks/123456789/abcdefgh"}',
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
    expect(body.embeds[0].title).toBe("DB latency spike");
    expect(body.embeds[0].description).toBe("[critical] DB latency spike");
  });

  test("throws an error containing the HTTP status on non-2xx responses", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response("Not Found", { status: 404, statusText: "Not Found" }),
    );
    const notification = selectNotificationSchema.parse({
      id: 1,
      name: "Discord",
      provider: "discord",
      workspaceId: 1,
      createdAt: new Date(),
      updatedAt: new Date(),
      data: '{"discord":"https://discord.com/api/webhooks/123456789/abcdefgh"}',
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
