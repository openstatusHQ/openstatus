import { selectNotificationSchema } from "@openstatus/db/src/schema";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { sendEscalation } from "./index";

describe("PagerDuty sendEscalation", () => {
  let fetchMock: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response(null, { status: 200 }));
  });

  afterEach(() => {
    fetchMock.mockRestore();
  });

  test("uses escalation_run:<runId>:<nodeId> as dedup_key and maps severity", async () => {
    const notification = selectNotificationSchema.parse({
      id: 1,
      name: "PagerDuty",
      provider: "pagerduty",
      workspaceId: 1,
      createdAt: new Date(),
      updatedAt: new Date(),
      data: '{"pagerduty":"{\\"integration_keys\\":[{\\"integration_key\\":\\"my_key\\",\\"name\\":\\"Default Service\\",\\"id\\":\\"ABCD\\",\\"type\\":\\"service\\"}],\\"account\\":{\\"subdomain\\":\\"test\\",\\"name\\":\\"test\\"}}"}',
    });

    await sendEscalation({
      notification,
      runId: 42,
      nodeId: "notify-primary",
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
    const body = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body));
    expect(body.dedup_key).toBe("escalation_run:42:notify-primary");
    expect(body.event_action).toBe("trigger");
    expect(body.payload.severity).toBe("critical");
    expect(body.payload.summary).toBe("DB latency spike");
  });

  test("throws an error containing the HTTP status on non-2xx responses", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response("Not Found", { status: 404, statusText: "Not Found" }),
    );
    const notification = selectNotificationSchema.parse({
      id: 1,
      name: "PagerDuty",
      provider: "pagerduty",
      workspaceId: 1,
      createdAt: new Date(),
      updatedAt: new Date(),
      data: '{"pagerduty":"{\\"integration_keys\\":[{\\"integration_key\\":\\"my_key\\",\\"name\\":\\"Default Service\\",\\"id\\":\\"ABCD\\",\\"type\\":\\"service\\"}],\\"account\\":{\\"subdomain\\":\\"test\\",\\"name\\":\\"test\\"}}"}',
    });

    await expect(
      sendEscalation({
        notification,
        runId: 42,
        nodeId: "notify-primary",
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

  test("reaches every key when the first one fails", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(null, { status: 400, statusText: "Bad Request" }),
    );
    const notification = selectNotificationSchema.parse({
      id: 1,
      name: "PagerDuty",
      provider: "pagerduty",
      workspaceId: 1,
      createdAt: new Date(),
      updatedAt: new Date(),
      data: JSON.stringify({
        pagerduty: JSON.stringify({
          integration_keys: ["key1", "key2"].map((key) => ({
            integration_key: key,
            name: key,
            id: key,
            type: "service",
          })),
          account: { subdomain: "test", name: "test" },
        }),
      }),
    });

    await expect(
      sendEscalation({
        notification,
        runId: 42,
        nodeId: "notify-primary",
        pathName: "Primary On-Call",
        title: "DB latency spike",
        message: "[critical] DB latency spike",
        severity: "critical",
        urgency: "high",
        triggeredAt: "2026-03-02T09:00:00.000Z",
      }),
    ).rejects.toThrow(/400/);

    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
