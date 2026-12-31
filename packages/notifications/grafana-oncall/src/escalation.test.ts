import { selectNotificationSchema } from "@openstatus/db/src/schema";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { sendEscalation } from "./index";

describe("Grafana OnCall sendEscalation", () => {
  let fetchMock: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response(null, { status: 200 }));
  });

  afterEach(() => {
    fetchMock.mockRestore();
  });

  test("uses escalation_run:<runId>:<nodeId> as alert_uid", async () => {
    const notification = selectNotificationSchema.parse({
      id: 1,
      name: "Grafana OnCall",
      provider: "grafana-oncall",
      workspaceId: 1,
      createdAt: new Date(),
      updatedAt: new Date(),
      data: '{"grafana-oncall":{"webhookUrl":"https://oncall.example.com/integrations/v1/webhook/abc"}}',
    });

    await sendEscalation({
      notification,
      runId: 42,
      nodeId: "notify-primary",
      pathName: "Primary On-Call",
      title: "DB latency spike",
      message: "[critical] DB latency spike",
      severity: "critical",
      urgency: "high",
      triggeredAt: "2026-03-02T09:00:00.000Z",
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const body = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body));
    expect(body.alert_uid).toBe("escalation_run:42:notify-primary");
    expect(body.state).toBe("alerting");
    expect(body.title).toBe("DB latency spike");
    expect(body.link_to_upstream_details).toBe("https://app.openstatus.dev/");
  });

  test("throws an error containing the HTTP status on non-2xx responses", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response("Not Found", { status: 404, statusText: "Not Found" }),
    );
    const notification = selectNotificationSchema.parse({
      id: 1,
      name: "Grafana OnCall",
      provider: "grafana-oncall",
      workspaceId: 1,
      createdAt: new Date(),
      updatedAt: new Date(),
      data: '{"grafana-oncall":{"webhookUrl":"https://oncall.example.com/integrations/v1/webhook/abc"}}',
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
    ).rejects.toThrow(/404/);
  });
});
