import "./test-preload.ts";
import { selectNotificationSchema } from "@openstatus/db/src/schema";
import { EmailClient } from "@openstatus/emails/src/client";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { sendEscalation } from "./index";

describe("Email sendEscalation", () => {
  let spy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    spy = vi
      .spyOn(EmailClient.prototype, "sendEscalationAlert")
      .mockResolvedValue(undefined);
  });

  afterEach(() => {
    spy.mockRestore();
  });

  test("sends escalation email without a monitor", async () => {
    const notification = selectNotificationSchema.parse({
      id: 1,
      name: "Email",
      provider: "email",
      workspaceId: 1,
      createdAt: new Date(),
      updatedAt: new Date(),
      data: '{"email":"oncall@openstatus.dev"}',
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

    expect(spy).toHaveBeenCalledWith({
      to: "oncall@openstatus.dev",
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

  test("propagates errors with statusCode from EmailClient.sendEscalationAlert", async () => {
    const emailError = Object.assign(
      new Error("Failed to send escalation email: HTTP 422 Invalid recipient"),
      { statusCode: 422 },
    );
    spy.mockRejectedValueOnce(emailError);

    const notification = selectNotificationSchema.parse({
      id: 1,
      name: "Email",
      provider: "email",
      workspaceId: 1,
      createdAt: new Date(),
      updatedAt: new Date(),
      data: '{"email":"oncall@openstatus.dev"}',
    });

    let thrown: unknown;
    try {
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
    } catch (err) {
      thrown = err;
    }

    expect(thrown).toBe(emailError);
    expect((thrown as { statusCode?: number }).statusCode).toBe(422);
  });
});
