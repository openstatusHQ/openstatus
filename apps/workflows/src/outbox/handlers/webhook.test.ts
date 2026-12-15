import { type Server, createServer } from "node:http";
import type { AddressInfo } from "node:net";

import type { ClaimedRow, DeadEntry, OutboxRow } from "@openstatus/outbox";
import type {
  DeliveryAttempt,
  DisabledWebhookEndpoint,
  WebhookDeliveryPayload,
  WebhookFanoutPayload,
} from "@openstatus/services/webhook";
import {
  webhookDelivery,
  webhookFanout,
} from "@openstatus/services/webhook/kinds";
import {
  DELIVERY_TIMEOUT_MS,
  RESPONSE_BODY_MAX_CHARS,
  buildPayload,
  generateSecret,
  verify,
} from "@openstatus/webhook";
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  test,
  vi,
} from "vitest";

import type { WorkflowsOutbox } from "../index";
import {
  DELIVERY_HANDLER_TIMEOUT_MS,
  type WebhookHandlerDeps,
  type WebhookOutbox,
  attachWebhookHandlers,
  createWebhookHandlers,
  emailClient,
  notifyEndpointDisabled,
  postWebhookEvent,
  reportFanoutDeadToSentry,
} from "./webhook";

const sentry = vi.hoisted(() => ({ captureException: vi.fn() }));
vi.mock("@sentry/node", () => sentry);

const services = vi.hoisted(() => ({
  systemContext: vi.fn(),
  listMembers: vi.fn(),
}));
vi.mock("@openstatus/services/workspace", () => ({
  systemContext: services.systemContext,
}));
vi.mock("@openstatus/services/member", () => ({
  listMembers: services.listMembers,
}));

// The workflows instance is what `attachWebhookHandlers` is called with.
const _assignable: (o: WorkflowsOutbox) => WebhookOutbox = (o) => o;

const signal = new AbortController().signal;
const ctx = { signal };

const SECRET = generateSecret();
const EVENT = {
  id: 11,
  workspaceId: 1,
  type: "status_report.created",
  data: { status_report: "45" },
  createdAt: new Date("2026-12-14T10:30:00.000Z"),
};

function row<T>(id: number, kind: string, payload: T): ClaimedRow<T> {
  return {
    id,
    kind,
    dedupKey: `dedup-${id}`,
    orderingKey: null,
    subjectKey: "webhook_endpoint:3",
    workspaceId: 1,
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

const deliveryRow = (deliveryId = 21) =>
  row<WebhookDeliveryPayload>(1, webhookDelivery.kind, { deliveryId });

function ready(): DeliveryAttempt {
  return {
    status: "ready",
    delivery: { id: 21, workspaceId: 1, endpointId: 3 },
    event: EVENT,
    endpoint: { id: 3, url: "https://hooks.example.com/in" },
    body: buildPayload(EVENT),
    secrets: [SECRET],
  } as unknown as DeliveryAttempt;
}

function disabledEndpoint(
  reason: DisabledWebhookEndpoint["reason"],
): DisabledWebhookEndpoint {
  return {
    id: 3,
    workspaceId: 1,
    host: "hooks.example.com",
    description: "Production",
    reason,
    disabledAt: new Date("2026-12-14T11:00:00.000Z"),
  };
}

function makeDeps(over: Partial<WebhookHandlerDeps> = {}) {
  const deps = {
    fanout: vi.fn(async () => ({
      status: "done" as const,
      deliveries: [{ id: 21, endpointId: 3 }],
    })),
    load: vi.fn(async () => ready()),
    record: vi.fn(async () => ({
      classification: "success" as const,
      disabledEndpoint: null,
    })),
    markFailed: vi.fn(async () => ({ failed: true, disabledEndpoint: null })),
    post: vi.fn(async () => ({ status: 200, body: "ok" })),
    notifyDisabled: vi.fn(async () => {}),
    reportDead: vi.fn(),
    ...over,
  } satisfies WebhookHandlerDeps;
  const outbox = { handle: vi.fn(), wake: vi.fn() };
  return { deps, outbox, handlers: createWebhookHandlers(outbox, deps) };
}

afterEach(() => {
  sentry.captureException.mockClear();
});

describe("attachWebhookHandlers", () => {
  test("attaches both kinds on the webhooks lane", () => {
    const { deps, outbox } = makeDeps();
    attachWebhookHandlers(outbox, deps);
    expect(outbox.handle.mock.calls.map((c) => [c[0].kind, c[0].lane])).toEqual(
      [
        [webhookFanout.kind, "webhooks"],
        [webhookDelivery.kind, "webhooks"],
      ],
    );
  });

  test("an attempt's handler outlives the request's own timeout", () => {
    expect(DELIVERY_HANDLER_TIMEOUT_MS).toBeGreaterThan(DELIVERY_TIMEOUT_MS);
  });
});

describe("fan-out", () => {
  const fanoutRow = row<WebhookFanoutPayload>(1, webhookFanout.kind, {
    eventId: 11,
  });

  test("expands the event and wakes the lane", async () => {
    const { deps, outbox, handlers } = makeDeps();
    expect(await handlers.fanout.deliver?.(fanoutRow, undefined, ctx)).toEqual({
      status: "delivered",
    });
    expect(deps.fanout).toHaveBeenCalledWith({ eventId: 11 });
    expect(outbox.wake.mock.calls).toEqual([["webhooks"]]);
  });

  test("a re-run that writes nothing still wakes the lane", async () => {
    const { outbox, handlers } = makeDeps({
      fanout: vi.fn(async () => ({ status: "done" as const, deliveries: [] })),
    });
    await handlers.fanout.deliver?.(fanoutRow, undefined, ctx);
    expect(outbox.wake.mock.calls).toEqual([["webhooks"]]);
  });

  test("a deleted event is skipped", async () => {
    const { outbox, handlers } = makeDeps({
      fanout: vi.fn(async () => ({
        status: "gone" as const,
        reason: "event_not_found" as const,
      })),
    });
    expect(await handlers.fanout.deliver?.(fanoutRow, undefined, ctx)).toEqual({
      status: "skipped",
      reason: "event_not_found",
    });
    expect(outbox.wake).not.toHaveBeenCalled();
  });

  test("dead letters are reported", async () => {
    const { deps, handlers } = makeDeps();
    await handlers.fanout.onDead?.([]);
    expect(deps.reportDead).toHaveBeenCalledWith([]);
  });
});

describe("delivery", () => {
  test("2xx: POSTs the exact body, signed, and is delivered", async () => {
    const { deps, handlers } = makeDeps();
    expect(
      await handlers.delivery.deliver?.(deliveryRow(), undefined, ctx),
    ).toEqual({ status: "delivered" });

    const [args] = deps.post.mock.calls[0] as unknown as [
      Parameters<WebhookHandlerDeps["post"]>[0],
    ];
    expect(args.url).toBe("https://hooks.example.com/in");
    expect(args.body).toBe(buildPayload(EVENT));
    expect(args.signal).toBe(signal);
    expect(args.headers["webhook-id"]).toBe("21");
    expect(
      await verify({ body: args.body, headers: args.headers, secret: SECRET }),
    ).toBe(true);
    expect(deps.record).toHaveBeenCalledWith({
      deliveryId: 21,
      result: { status: 200 },
      responseBody: "ok",
    });
    expect(deps.notifyDisabled).not.toHaveBeenCalled();
  });

  test("a retry status records the attempt and throws", async () => {
    const { deps, handlers } = makeDeps({
      post: vi.fn(async () => ({ status: 500, body: "boom" })),
      record: vi.fn(async () => ({
        classification: "retry" as const,
        disabledEndpoint: null,
      })),
    });
    await expect(
      handlers.delivery.deliver?.(deliveryRow(), undefined, ctx),
    ).rejects.toThrow("HTTP 500");
    expect(deps.record).toHaveBeenCalledWith({
      deliveryId: 21,
      result: { status: 500 },
      responseBody: "boom",
    });
  });

  test("a thrown request is recorded as an error and retried", async () => {
    const error = new Error("Timed out after 15000ms");
    const { deps, handlers } = makeDeps({
      post: vi.fn(async () => {
        throw error;
      }),
    });
    await expect(
      handlers.delivery.deliver?.(deliveryRow(), undefined, ctx),
    ).rejects.toThrow("Timed out after 15000ms");
    expect(deps.record).toHaveBeenCalledWith({
      deliveryId: 21,
      result: { error },
    });
  });

  test("an outbox shutdown mid-send records nothing and is retried", async () => {
    const stopping = new AbortController();
    const { deps, handlers } = makeDeps({
      post: vi.fn(async ({ signal }) => {
        stopping.abort(new Error("outbox stopping"));
        signal.throwIfAborted();
        return { status: 200, body: null };
      }),
    });
    await expect(
      handlers.delivery.deliver?.(deliveryRow(), undefined, {
        signal: stopping.signal,
      }),
    ).rejects.toThrow("outbox stopping");
    expect(deps.post).toHaveBeenCalledTimes(1);
    expect(deps.record).not.toHaveBeenCalled();
  });

  test("410 is dead and tells the workspace its endpoint is disabled", async () => {
    const { deps, handlers } = makeDeps({
      post: vi.fn(async () => ({ status: 410, body: null })),
      record: vi.fn(async () => ({
        classification: "gone" as const,
        disabledEndpoint: disabledEndpoint("gone"),
      })),
    });
    expect(
      await handlers.delivery.deliver?.(deliveryRow(), undefined, ctx),
    ).toEqual({ status: "dead", error: "HTTP 410" });
    expect(deps.notifyDisabled).toHaveBeenCalledWith({
      endpoint: disabledEndpoint("gone"),
      deliveryId: 21,
    });
  });

  test("410 on an endpoint already disabled tells no one", async () => {
    const { deps, handlers } = makeDeps({
      post: vi.fn(async () => ({ status: 410, body: null })),
      record: vi.fn(async () => ({
        classification: "gone" as const,
        disabledEndpoint: null,
      })),
    });
    await handlers.delivery.deliver?.(deliveryRow(), undefined, ctx);
    expect(deps.notifyDisabled).not.toHaveBeenCalled();
  });

  test("a disabled endpoint fails the delivery and skips", async () => {
    const { deps, handlers } = makeDeps({
      load: vi.fn(async () => ({
        status: "skip" as const,
        reason: "endpoint_disabled" as const,
      })),
    });
    expect(
      await handlers.delivery.deliver?.(deliveryRow(), undefined, ctx),
    ).toEqual({ status: "skipped", reason: "endpoint_disabled" });
    expect(deps.markFailed).toHaveBeenCalledWith({
      deliveryId: 21,
      reason: "endpoint_disabled",
    });
    expect(deps.post).not.toHaveBeenCalled();
  });

  test.each(["delivery_not_found", "delivery_settled"] as const)(
    "%s is skipped without a write",
    async (reason) => {
      const { deps, handlers } = makeDeps({
        load: vi.fn(async () => ({ status: "skip" as const, reason })),
      });
      expect(
        await handlers.delivery.deliver?.(deliveryRow(), undefined, ctx),
      ).toEqual({ status: "skipped", reason });
      expect(deps.markFailed).not.toHaveBeenCalled();
      expect(deps.post).not.toHaveBeenCalled();
    },
  );
});

describe("delivery onDead", () => {
  function dead(deliveryId: number | null): DeadEntry<WebhookDeliveryPayload> {
    const { payload: _payload, ...claimed } = deliveryRow(deliveryId ?? 0);
    return {
      row: { ...claimed, payload: null } as OutboxRow,
      payload: deliveryId === null ? null : { deliveryId },
      error: "HTTP 503",
    };
  }

  test("fails each delivery as expired", async () => {
    const { deps, handlers } = makeDeps();
    await handlers.delivery.onDead?.([dead(21), dead(22), dead(null)]);
    expect(deps.markFailed.mock.calls).toEqual([
      [{ deliveryId: 21, reason: "expired" }],
      [{ deliveryId: 22, reason: "expired" }],
    ]);
    expect(deps.notifyDisabled).not.toHaveBeenCalled();
    expect(sentry.captureException).not.toHaveBeenCalled();
  });

  test("an endpoint it disables is reported to the workspace", async () => {
    const { deps, handlers } = makeDeps({
      markFailed: vi.fn(async () => ({
        failed: true,
        disabledEndpoint: disabledEndpoint("failing"),
      })),
    });
    await handlers.delivery.onDead?.([dead(21)]);
    expect(deps.notifyDisabled).toHaveBeenCalledWith({
      endpoint: disabledEndpoint("failing"),
      deliveryId: 21,
    });
  });

  test("a failed write is reported and the rest still run", async () => {
    const markFailed = vi
      .fn<WebhookHandlerDeps["markFailed"]>()
      .mockRejectedValueOnce(new Error("SQLITE_BUSY"))
      .mockResolvedValue({ failed: true, disabledEndpoint: null });
    const { handlers } = makeDeps({ markFailed });
    await handlers.delivery.onDead?.([dead(21), dead(22)]);
    expect(markFailed).toHaveBeenCalledTimes(2);
    expect(sentry.captureException).toHaveBeenCalledTimes(1);
  });
});

describe("notifyEndpointDisabled", () => {
  const sendEmail = vi.spyOn(emailClient, "sendWebhookEndpointDisabled");

  afterEach(() => {
    sendEmail.mockReset();
    services.systemContext.mockReset();
    services.listMembers.mockReset();
  });

  test("emails the members what the disable returned: the host, not the URL", async () => {
    services.systemContext.mockResolvedValue({ workspace: { id: 1 } });
    services.listMembers.mockResolvedValue([
      { user: { email: "a@example.com" } },
      { user: { email: " " } },
    ]);
    sendEmail.mockResolvedValue(undefined);
    await notifyEndpointDisabled({
      endpoint: disabledEndpoint("failing"),
      deliveryId: 21,
    });
    expect(services.systemContext).toHaveBeenCalledWith(1, "webhook-delivery");
    expect(sendEmail).toHaveBeenCalledWith({
      to: ["a@example.com"],
      endpointHost: "hooks.example.com",
      description: "Production",
      reason: "failing",
      disabledAt: new Date("2026-12-14T11:00:00.000Z"),
    });
  });

  test("a failure is reported, never thrown", async () => {
    services.systemContext.mockResolvedValue({ workspace: { id: 1 } });
    services.listMembers.mockRejectedValue(new Error("SQLITE_BUSY"));
    await notifyEndpointDisabled({
      endpoint: disabledEndpoint("gone"),
      deliveryId: 21,
    });
    expect(sendEmail).not.toHaveBeenCalled();
    expect(sentry.captureException).toHaveBeenCalledTimes(1);
  });
});

describe("reportFanoutDeadToSentry", () => {
  test("one event per workspace, ids only", () => {
    const entry = (id: number, workspaceId: number): DeadEntry<unknown> => ({
      row: { ...row(id, webhookFanout.kind, null), workspaceId } as OutboxRow,
      payload: null,
      error: "SQLITE_BUSY",
    });
    reportFanoutDeadToSentry([entry(1, 1), entry(2, 1), entry(3, 2)]);
    expect(sentry.captureException).toHaveBeenCalledTimes(2);
    expect(sentry.captureException.mock.calls[0]?.[1]).toMatchObject({
      tags: { kind: webhookFanout.kind, workspace_id: "1" },
      extra: { count: 2, sample_outbox_ids: [1, 2] },
    });
  });
});

describe("postWebhookEvent", () => {
  type Received = {
    headers: Record<string, string | string[] | undefined>;
    body: string;
  };
  let server: Server;
  let base: string;
  const received: Received[] = [];
  let respond: (res: import("node:http").ServerResponse) => void;

  beforeAll(async () => {
    server = createServer((req, res) => {
      let body = "";
      req.setEncoding("utf8");
      req.on("data", (chunk: string) => {
        body += chunk;
      });
      req.on("end", () => {
        received.push({ headers: req.headers, body });
        respond(res);
      });
    });
    await new Promise<void>((resolve) =>
      server.listen(0, "127.0.0.1", resolve),
    );
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  afterEach(() => {
    received.length = 0;
  });

  test("sends the body and headers as given and reads the status", async () => {
    respond = (res) => res.writeHead(204).end();
    const result = await postWebhookEvent({
      url: `${base}/hook`,
      headers: { "content-type": "application/json", "webhook-id": "7" },
      body: '{"a":1}',
      timeoutMs: 2_000,
      fetch,
    });
    expect(result).toEqual({ status: 204, body: null });
    expect(received[0]?.body).toBe('{"a":1}');
    expect(received[0]?.headers["webhook-id"]).toBe("7");
  });

  test("reads no more of an endless body than it keeps", async () => {
    respond = (res) => {
      res.writeHead(500, { "content-type": "text/plain" });
      const chunk = "x".repeat(4096);
      const timer = setInterval(() => res.write(chunk), 5);
      res.on("close", () => clearInterval(timer));
    };
    const result = await postWebhookEvent({
      url: `${base}/hook`,
      headers: {},
      body: "{}",
      timeoutMs: 2_000,
      fetch,
    });
    expect(result.status).toBe(500);
    expect(result.body).toHaveLength(RESPONSE_BODY_MAX_CHARS);
  });

  test("a slow endpoint times out", async () => {
    respond = () => {};
    await expect(
      postWebhookEvent({
        url: `${base}/hook`,
        headers: {},
        body: "{}",
        timeoutMs: 100,
        fetch,
      }),
    ).rejects.toThrow("Timed out after 100ms");
  });

  test("a refused connection names the cause, not the address", async () => {
    const closed = createServer();
    await new Promise<void>((resolve) =>
      closed.listen(0, "127.0.0.1", resolve),
    );
    const port = (closed.address() as AddressInfo).port;
    await new Promise<void>((resolve) => closed.close(() => resolve()));
    const error = await postWebhookEvent({
      url: `http://127.0.0.1:${port}/hook`,
      headers: {},
      body: "{}",
      timeoutMs: 2_000,
      fetch,
    }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toBe("Request failed (ECONNREFUSED)");
  });

  test("safeFetch refuses a private address before sending", async () => {
    respond = (res) => res.writeHead(200).end();
    await expect(
      postWebhookEvent({
        url: `${base}/hook`,
        headers: {},
        body: "{}",
        timeoutMs: 2_000,
      }),
    ).rejects.toThrow("private or internal address");
    expect(received).toHaveLength(0);
  });
});
