import { sendEscalation as sendWhatsappEscalation } from "@openstatus/notification-bird-whatsapp";
import { sendEscalation as sendDiscordEscalation } from "@openstatus/notification-discord";
import { sendEscalation as sendEmailEscalation } from "@openstatus/notification-emails";
import { sendEscalation as sendGoogleChatEscalation } from "@openstatus/notification-google-chat";
import { sendEscalation as sendGrafanaOncallEscalation } from "@openstatus/notification-grafana-oncall";
import { sendEscalation as sendMsTeamsEscalation } from "@openstatus/notification-ms-teams";
import { sendEscalation as sendNtfyEscalation } from "@openstatus/notification-ntfy";
import { sendEscalation as sendOpsGenieEscalation } from "@openstatus/notification-opsgenie";
import { sendEscalation as sendPagerdutyEscalation } from "@openstatus/notification-pagerduty";
import { sendEscalation as sendSlackEscalation } from "@openstatus/notification-slack";
import { sendEscalation as sendTelegramEscalation } from "@openstatus/notification-telegram";
import { sendEscalation as sendSmsEscalation } from "@openstatus/notification-twillio-sms";
import { sendEscalation as sendWebhookEscalation } from "@openstatus/notification-webhook";
import type { ClaimedRow } from "@openstatus/outbox";
import type { EscalationRun, Notification } from "@openstatus/services";
import type {
  EscalationDeliveryBatch,
  EscalationDeliveryPayload,
} from "@openstatus/services/escalation";
import { escalationDelivery } from "@openstatus/services/escalation";
import { afterEach, describe, expect, test, vi } from "vitest";
import { ZodError } from "zod";

import { escalationProviderToFunction } from "./escalation-channels";
import {
  type EscalationDeliveryHandlerDeps,
  PermanentDeliveryError,
  TransientDeliveryError,
  classifyDeliveryError,
  createEscalationDeliveryHandler,
  defaultEscalationDeliveryHandlerDeps,
} from "./escalation-delivery";

const sentry = vi.hoisted(() => ({ captureException: vi.fn() }));
vi.mock("@sentry/node", () => sentry);

const ctx = { signal: new AbortController().signal };

function makeRun(over: Partial<EscalationRun> = {}): EscalationRun {
  const now = new Date("2026-03-02T09:00:00.000Z");
  return {
    id: 42,
    workspaceId: 1,
    pathId: 7,
    alertId: null,
    pathVersion: 1,
    definitionSnapshot: { schemaVersion: 1, steps: [] },
    status: "running",
    title: "DB latency spike",
    summary: "p99 > 2s",
    severity: "critical",
    triggerPayload: {},
    liveAttributes: {},
    idempotencyKey: null,
    state: { frames: [], totalStepsExecuted: 0 },
    stepSeq: 0,
    nextStepAt: null,
    acknowledgedAt: null,
    acknowledgedBy: null,
    resolvedAt: null,
    resolvedBy: null,
    canceledAt: null,
    canceledBy: null,
    completedAt: null,
    lastError: null,
    createdAt: now,
    updatedAt: now,
    ...over,
  };
}

function makeWebhookNotification(
  over: Partial<Notification> = {},
): Notification {
  const now = new Date("2026-03-02T09:00:00.000Z");
  return {
    id: 10,
    name: "Webhook",
    provider: "webhook",
    workspaceId: 1,
    createdAt: now,
    updatedAt: now,
    data: '{"webhook":{"endpoint":"https://example.com/hook","headers":[]}}',
    ...over,
  };
}

function makeRow(
  over: Partial<EscalationDeliveryPayload> = {},
): ClaimedRow<EscalationDeliveryPayload> {
  const payload: EscalationDeliveryPayload = {
    runId: 42,
    workspaceId: 1,
    stepSeq: 0,
    intentIndex: 0,
    nodeId: "notify-1",
    targetIndex: 0,
    target: { type: "channel", notificationId: 10 },
    urgency: "high",
    title: "DB latency spike",
    summary: "p99 > 2s",
    message: "[critical] DB latency spike",
    severity: "critical",
    pathName: "Primary On-Call",
    stepLabel: "Page L1",
    triggeredAt: "2026-03-02T09:00:00.000Z",
    ...over,
  };
  return {
    id: 1,
    kind: escalationDelivery.kind,
    dedupKey: "escalation_delivery:42:0:0:0",
    orderingKey: null,
    subjectKey: "escalation_run:42",
    workspaceId: payload.workspaceId,
    payload,
    deliveryStatus: "pending",
    outcome: null,
    attempts: 1,
    nextAttemptAt: 0,
    deadlineAt: 0,
    lockedBy: "w",
    lockedUntil: 0,
    settledAt: null,
    lastError: null,
    createdAt: 0,
  };
}

function makeDeps(over: Partial<EscalationDeliveryHandlerDeps> = {}) {
  const deps: EscalationDeliveryHandlerDeps = {
    loadBatch: vi.fn(async (): Promise<EscalationDeliveryBatch> => ({
      runs: new Map([[42, makeRun()]]),
      notifications: new Map([[10, makeWebhookNotification()]]),
      smsBlocked: new Map(),
    })),
    send: vi.fn(async () => {}),
    recordOutcome: vi.fn(async () => {}),
    existingRunIds: vi.fn(async () => new Set([42])),
    reportDead: vi.fn(),
    ...over,
  };
  return { deps, handler: createEscalationDeliveryHandler(deps) };
}

describe("escalationProviderToFunction", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  test("maps all 13 providers strictly to their sendEscalation implementation", () => {
    expect(Object.keys(escalationProviderToFunction).sort()).toEqual([
      "discord",
      "email",
      "google-chat",
      "grafana-oncall",
      "ms-teams",
      "ntfy",
      "opsgenie",
      "pagerduty",
      "slack",
      "sms",
      "telegram",
      "webhook",
      "whatsapp",
    ]);

    expect(escalationProviderToFunction.discord).toBe(sendDiscordEscalation);
    expect(escalationProviderToFunction.email).toBe(sendEmailEscalation);
    expect(escalationProviderToFunction["google-chat"]).toBe(
      sendGoogleChatEscalation,
    );
    expect(escalationProviderToFunction["grafana-oncall"]).toBe(
      sendGrafanaOncallEscalation,
    );
    expect(escalationProviderToFunction["ms-teams"]).toBe(
      sendMsTeamsEscalation,
    );
    expect(escalationProviderToFunction.ntfy).toBe(sendNtfyEscalation);
    expect(escalationProviderToFunction.opsgenie).toBe(sendOpsGenieEscalation);
    expect(escalationProviderToFunction.pagerduty).toBe(
      sendPagerdutyEscalation,
    );
    expect(escalationProviderToFunction.slack).toBe(sendSlackEscalation);
    expect(escalationProviderToFunction.sms).toBe(sendSmsEscalation);
    expect(escalationProviderToFunction.telegram).toBe(sendTelegramEscalation);
    expect(escalationProviderToFunction.webhook).toBe(sendWebhookEscalation);
    expect(escalationProviderToFunction.whatsapp).toBe(sendWhatsappEscalation);
  });

  test("defaultEscalationDeliveryHandlerDeps.send dispatches to the provider function", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response(null, { status: 200 }));

    await defaultEscalationDeliveryHandlerDeps.send({
      notification: makeWebhookNotification(),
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
    const body = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body));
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
});

describe("classifyDeliveryError", () => {
  test("preserves existing PermanentDeliveryError and TransientDeliveryError instances", () => {
    const perm = new PermanentDeliveryError("bad config");
    const trans = new TransientDeliveryError("timeout");
    expect(classifyDeliveryError(perm)).toBe(perm);
    expect(classifyDeliveryError(trans)).toBe(trans);
  });

  test("classifies ZodError and SyntaxError as permanent", () => {
    expect(classifyDeliveryError(new ZodError([]))).toBeInstanceOf(
      PermanentDeliveryError,
    );
    expect(classifyDeliveryError(new SyntaxError("bad json"))).toBeInstanceOf(
      PermanentDeliveryError,
    );
  });

  test.each([400, 401, 403, 404, 410, 422])(
    "classifies structured statusCode/status %i as permanent",
    (code) => {
      expect(
        classifyDeliveryError({ statusCode: code, message: "rejected" }),
      ).toBeInstanceOf(PermanentDeliveryError);
      expect(
        classifyDeliveryError({ status: code, message: "rejected" }),
      ).toBeInstanceOf(PermanentDeliveryError);
    },
  );

  test.each([429, 500, 502, 503])(
    "classifies structured statusCode/status %i as transient",
    (code) => {
      expect(
        classifyDeliveryError({ statusCode: code, message: "retry me" }),
      ).toBeInstanceOf(TransientDeliveryError);
      expect(
        classifyDeliveryError({ status: code, message: "retry me" }),
      ).toBeInstanceOf(TransientDeliveryError);
    },
  );

  test.each([
    "Failed to send Slack notification: 404 Not Found",
    "HTTP 401 Unauthorized",
    "Bad request (400)",
  ])(
    "classifies HTTP status pattern in Error message as permanent: %s",
    (message) => {
      expect(classifyDeliveryError(new Error(message))).toBeInstanceOf(
        PermanentDeliveryError,
      );
    },
  );

  test.each([
    "Run #404 failed to connect",
    "Timed out after 4000ms",
    "Node 401 connection reset",
    "connect ECONNREFUSED",
  ])("does not false-positive on incidental numbers: %s", (message) => {
    expect(classifyDeliveryError(new Error(message))).toBeInstanceOf(
      TransientDeliveryError,
    );
  });

  test("handles plain string errors", () => {
    expect(classifyDeliveryError("HTTP 403 Forbidden")).toBeInstanceOf(
      PermanentDeliveryError,
    );
    expect(classifyDeliveryError("network down")).toBeInstanceOf(
      TransientDeliveryError,
    );
  });
});

describe("createEscalationDeliveryHandler", () => {
  test("load filters out non-channel targets from notificationIds", async () => {
    const { deps, handler } = makeDeps();
    const rows = [
      makeRow({ target: { type: "channel", notificationId: 10 } }),
      makeRow({ target: { type: "user", userId: 5 } }),
      makeRow({ target: { type: "schedule", scheduleId: 3 } }),
      makeRow({ target: { type: "channel", notificationId: 11 } }),
    ];

    await handler.load?.(rows, ctx);

    expect(deps.loadBatch).toHaveBeenCalledWith({
      runIds: [42, 42, 42, 42],
      notificationIds: [10, 11],
      workspaceIds: [1, 1, 1, 1],
    });
  });

  test.each([
    { target: { type: "user" as const, userId: 5 }, targetType: "user" },
    {
      target: { type: "schedule" as const, scheduleId: 3 },
      targetType: "schedule",
    },
  ])(
    "deliver skips deferred target type $targetType without calling send",
    async ({ target, targetType }) => {
      const { deps, handler } = makeDeps();
      const loaded: EscalationDeliveryBatch = {
        runs: new Map([[42, makeRun()]]),
        notifications: new Map(),
        smsBlocked: new Map(),
      };

      const outcome = await handler.deliver?.(makeRow({ target }), loaded, ctx);

      expect(outcome).toEqual({
        status: "skipped",
        reason: "target-type-not-supported-in-v1",
      });
      expect(deps.send).not.toHaveBeenCalled();
      expect(deps.recordOutcome).toHaveBeenCalledWith({
        runId: 42,
        workspaceId: 1,
        stepSeq: 0,
        nodeId: "notify-1",
        type: "delivery_skipped",
        summary: `Skipped unsupported target type "${targetType}" (deferred in v1)`,
        metadata: {
          reason: "target-type-not-supported-in-v1",
          targetType,
          ...(target.type === "user" ? { userId: target.userId } : {}),
        },
      });
    },
  );

  test.each(["acknowledged", "resolved", "canceled", "failed"] as const)(
    "deliver skips halted run status %s",
    async (status) => {
      const { deps, handler } = makeDeps();
      const loaded: EscalationDeliveryBatch = {
        runs: new Map([[42, makeRun({ status })]]),
        notifications: new Map([[10, makeWebhookNotification()]]),
        smsBlocked: new Map(),
      };

      const outcome = await handler.deliver?.(makeRow(), loaded, ctx);

      expect(outcome).toEqual({ status: "skipped", reason: "run-halted" });
      expect(deps.send).not.toHaveBeenCalled();
      expect(deps.recordOutcome).toHaveBeenCalledWith({
        runId: 42,
        workspaceId: 1,
        stepSeq: 0,
        nodeId: "notify-1",
        type: "delivery_skipped",
        summary: `Skipped delivery: run is ${status}`,
        metadata: { reason: "run-halted", status },
      });
    },
  );

  test("deliver still sends when run status is completed", async () => {
    const { deps, handler } = makeDeps();
    const loaded: EscalationDeliveryBatch = {
      runs: new Map([[42, makeRun({ status: "completed" })]]),
      notifications: new Map([[10, makeWebhookNotification()]]),
      smsBlocked: new Map(),
    };

    const outcome = await handler.deliver?.(makeRow(), loaded, ctx);

    expect(outcome).toEqual({ status: "delivered" });
    expect(deps.send).toHaveBeenCalledTimes(1);
    expect(deps.recordOutcome).toHaveBeenCalledWith(
      expect.objectContaining({
        runId: 42,
        type: "delivery_succeeded",
      }),
    );
  });
});
