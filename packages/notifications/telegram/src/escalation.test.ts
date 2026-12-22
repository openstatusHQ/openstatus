import { selectNotificationSchema } from "@openstatus/db/src/schema";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { sendEscalation } from "./index";

describe("Telegram sendEscalation", () => {
  let fetchMock: ReturnType<typeof vi.spyOn>;
  let savedToken: string | undefined;

  beforeEach(() => {
    savedToken = process.env.TELEGRAM_BOT_TOKEN;
    process.env.TELEGRAM_BOT_TOKEN = "test-bot-token";
    fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response(null, { status: 200 }));
  });

  afterEach(() => {
    fetchMock.mockRestore();
    if (savedToken === undefined) {
      delete process.env.TELEGRAM_BOT_TOKEN;
    } else {
      process.env.TELEGRAM_BOT_TOKEN = savedToken;
    }
  });

  test("sends escalation message without a monitor", async () => {
    const notification = selectNotificationSchema.parse({
      id: 1,
      name: "Telegram",
      provider: "telegram",
      workspaceId: 1,
      createdAt: new Date(),
      updatedAt: new Date(),
      data: '{"telegram":{"chatId":"123456"}}',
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
    const url = new URL(String(fetchMock.mock.calls[0]?.[0]));
    expect(url.searchParams.get("chat_id")).toBe("123456");
    expect(url.searchParams.get("text")).toContain("DB latency spike");
    expect(url.searchParams.get("text")).toContain("Run #42");
  });

  test("throws an error containing the HTTP status on non-2xx responses", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response("Not Found", { status: 404, statusText: "Not Found" }),
    );
    const notification = selectNotificationSchema.parse({
      id: 1,
      name: "Telegram",
      provider: "telegram",
      workspaceId: 1,
      createdAt: new Date(),
      updatedAt: new Date(),
      data: '{"telegram":{"chatId":"123456"}}',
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
