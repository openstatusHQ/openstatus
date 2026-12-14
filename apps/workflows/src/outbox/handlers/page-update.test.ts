import type { ClaimedRow, DeliveryOutcome } from "@openstatus/outbox";
import {
  type PageUpdate,
  type PageUpdateDeliveries,
  type PageUpdateDeliveryPayload,
  type PageUpdateFanoutPayload,
  type Subscription,
  WebhookSendError,
  pageUpdateEmail,
  pageUpdateEmailFingerprint,
  pageUpdateFanout,
  pageUpdateSlack,
  pageUpdateSubjectKey,
  pageUpdateWebhook,
} from "@openstatus/services/page-update";
import { afterEach, describe, expect, test, vi } from "vitest";

import type { WorkflowsOutbox } from "../index";
import {
  type PageUpdateHandlerDeps,
  type PageUpdateOutbox,
  attachPageUpdateHandlers,
  createPageUpdateHandlers,
  emailBatchIdempotencyKey,
  reportDeadToSentry,
} from "./page-update";

const sentry = vi.hoisted(() => ({ captureException: vi.fn() }));
vi.mock("@sentry/node", () => sentry);

// The workflows instance is what `attachPageUpdateHandlers` is called with.
const _assignable: (o: WorkflowsOutbox) => PageUpdateOutbox = (o) => o;

const signal = new AbortController().signal;
const ctx = { signal };

const UPDATE_ID = 7;
const CREATED_AT = new Date("2026-01-01T10:00:00.000Z");

const subjectOf = (updateId: number) =>
  pageUpdateSubjectKey("status_report_update", updateId, CREATED_AT);

function makeUpdate(over: Partial<PageUpdate> = {}): PageUpdate {
  return {
    id: 3,
    pageId: 1,
    title: "API degraded",
    status: "investigating",
    message: "looking",
    pageComponentIds: [],
    pageComponents: [],
    date: "2026-01-01T10:00:00.000Z",
    updateId: UPDATE_ID,
    ...over,
  };
}

function makeSub(id: number, over: Partial<Subscription> = {}): Subscription {
  return {
    id,
    pageId: 1,
    pageName: "Acme",
    pageSlug: "acme",
    customDomain: null,
    componentIds: [],
    channelType: "email",
    email: `user-${id}@example.com`,
    token: `tok-${id}`,
    acceptedAt: new Date(),
    ...over,
  };
}

function row<T>(
  id: number,
  kind: string,
  payload: T,
  subjectKey = subjectOf(UPDATE_ID),
): ClaimedRow<T> {
  return {
    id,
    kind,
    dedupKey: `dedup-${id}`,
    orderingKey: null,
    subjectKey,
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

function deliveryRow(
  id: number,
  subscriberId: number,
  kind = pageUpdateEmail.kind,
  updateId = UPDATE_ID,
): ClaimedRow<PageUpdateDeliveryPayload> {
  return row(
    id,
    kind,
    { type: "status_report_update", updateId, subscriberId },
    subjectOf(updateId),
  );
}

function deliveries(
  subs: Subscription[],
  updates: Record<number, PageUpdate> = { [UPDATE_ID]: makeUpdate() },
): PageUpdateDeliveries {
  return {
    updates: new Map(
      Object.entries(updates).map(([id, u]) => [subjectOf(Number(id)), u]),
    ),
    subscribers: new Map(subs.map((s) => [s.id, s])),
  };
}

function makeDeps(over: Partial<PageUpdateHandlerDeps> = {}) {
  const deps: PageUpdateHandlerDeps = {
    fanOut: vi.fn(async () => ({
      status: "done" as const,
      inserted: 0,
      lanes: [],
    })),
    load: vi.fn(async () => deliveries([])),
    sendEmailBatch: vi.fn(async () => ({ ok: true as const })),
    sendWebhook: vi.fn(async () => {}),
    sendSlack: vi.fn(async () => ({ status: "delivered" as const })),
    reportDead: vi.fn(),
    ...over,
  };
  const outbox = { handle: vi.fn(), wake: vi.fn() };
  return { deps, outbox, handlers: createPageUpdateHandlers(outbox, deps) };
}

describe("attachPageUpdateHandlers", () => {
  test("attaches all four kinds", () => {
    const { deps, outbox } = makeDeps();
    attachPageUpdateHandlers(outbox, deps);
    expect(outbox.handle.mock.calls.map((c) => c[0].kind)).toEqual([
      pageUpdateFanout.kind,
      pageUpdateEmail.kind,
      pageUpdateWebhook.kind,
      pageUpdateSlack.kind,
    ]);
    for (const [, handler] of outbox.handle.mock.calls) {
      expect(Boolean(handler.deliver) !== Boolean(handler.deliverBatch)).toBe(
        true,
      );
    }
  });
});

describe("fan-out", () => {
  const fanoutSubject = pageUpdateSubjectKey(
    "maintenance_update",
    9,
    CREATED_AT,
  );
  const fanoutRow = row<PageUpdateFanoutPayload>(
    1,
    pageUpdateFanout.kind,
    { type: "maintenance_update", updateId: 9 },
    fanoutSubject,
  );

  test("expands the update of the row's subject and wakes both delivery lanes", async () => {
    const { deps, outbox, handlers } = makeDeps({
      fanOut: vi.fn(async () => ({
        status: "done" as const,
        inserted: 3,
        lanes: ["hooks", "subscribers"],
      })),
    });
    const outcome = await handlers.fanout.deliver?.(fanoutRow, undefined, ctx);
    expect(outcome).toEqual({ status: "delivered" });
    expect(deps.fanOut).toHaveBeenCalledWith({
      type: "maintenance_update",
      updateId: 9,
      subjectKey: fanoutSubject,
      signal,
    });
    expect(outbox.wake.mock.calls).toEqual([["subscribers"], ["hooks"]]);
  });

  test("a retry that writes no new row still wakes both lanes", async () => {
    // the slices an earlier attempt wrote are waiting on lanes that never poll
    const { outbox, handlers } = makeDeps({
      fanOut: vi.fn(async () => ({
        status: "done" as const,
        inserted: 0,
        lanes: [],
      })),
    });
    await handlers.fanout.deliver?.(fanoutRow, undefined, ctx);
    expect(outbox.wake.mock.calls).toEqual([["subscribers"], ["hooks"]]);
  });

  test("a dead-lettered fan-out wakes both lanes for the slices it did write", async () => {
    const { deps, outbox, handlers } = makeDeps();
    await handlers.fanout.onDead?.([]);
    expect(outbox.wake.mock.calls).toEqual([["subscribers"], ["hooks"]]);
    expect(deps.reportDead).toHaveBeenCalledWith([]);
  });

  test("an id that now belongs to another update is skipped", async () => {
    const { outbox, handlers } = makeDeps({
      fanOut: vi.fn(async () => ({
        status: "gone" as const,
        reason: "update_gone" as const,
      })),
    });
    expect(await handlers.fanout.deliver?.(fanoutRow, undefined, ctx)).toEqual({
      status: "skipped",
      reason: "update_gone",
    });
    expect(outbox.wake).not.toHaveBeenCalled();
  });

  test("a gone update or page is skipped", async () => {
    const { outbox, handlers } = makeDeps({
      fanOut: vi.fn(async () => ({
        status: "gone" as const,
        reason: "page_not_found" as const,
      })),
    });
    expect(await handlers.fanout.deliver?.(fanoutRow, undefined, ctx)).toEqual({
      status: "skipped",
      reason: "page_not_found",
    });
    expect(outbox.wake).not.toHaveBeenCalled();
  });

  test("a failing slice throws, so the row retries", async () => {
    const { handlers } = makeDeps({
      fanOut: vi.fn(async () => {
        throw new Error("SQLITE_BUSY");
      }),
    });
    await expect(
      handlers.fanout.deliver?.(fanoutRow, undefined, ctx),
    ).rejects.toThrow("SQLITE_BUSY");
  });
});

describe("email", () => {
  test("one batch call per update, keyed by the sorted row ids and the payload", async () => {
    const other = makeUpdate({ updateId: 8, message: "other" });
    const { deps, handlers } = makeDeps();
    const rows = [
      deliveryRow(12, 2),
      deliveryRow(11, 1),
      deliveryRow(13, 3, pageUpdateEmail.kind, 8),
    ];
    const outcomes = await handlers.email.deliverBatch?.(
      rows,
      deliveries([makeSub(1), makeSub(2), makeSub(3)], {
        [UPDATE_ID]: makeUpdate(),
        8: other,
      }),
      ctx,
    );

    expect(deps.sendEmailBatch).toHaveBeenCalledTimes(2);
    const calls = vi.mocked(deps.sendEmailBatch).mock.calls.map((c) => c[0]);
    // sent in row id order, whatever order the claim returned
    expect(calls[0].subscriptions.map((s) => s.id)).toEqual([1, 2]);
    expect(calls[0].idempotencyKey).toBe(
      emailBatchIdempotencyKey(
        [11, 12],
        pageUpdateEmailFingerprint([makeSub(1), makeSub(2)], makeUpdate()),
      ),
    );
    expect(calls[1].pageUpdate).toBe(other);
    expect(calls[1].idempotencyKey).toBe(
      emailBatchIdempotencyKey(
        [13],
        pageUpdateEmailFingerprint([makeSub(3)], other),
      ),
    );
    expect(outcomes).toEqual(
      new Map([
        [12, { status: "delivered" }],
        [11, { status: "delivered" }],
        [13, { status: "delivered" }],
      ]),
    );
  });

  test("the key does not depend on claim order and differs per row set", () => {
    expect(emailBatchIdempotencyKey([3, 1, 2], "fp")).toBe(
      emailBatchIdempotencyKey([1, 2, 3], "fp"),
    );
    expect(emailBatchIdempotencyKey([1, 2], "fp")).not.toBe(
      emailBatchIdempotencyKey([1, 2, 3], "fp"),
    );
  });

  test("a retry of the same rows after an edit is a new key; without one it is the same", async () => {
    const { deps, handlers } = makeDeps();
    const rows = [deliveryRow(1, 1), deliveryRow(2, 2)];
    const subs = [makeSub(1), makeSub(2)];

    await handlers.email.deliverBatch?.(rows, deliveries(subs), ctx);
    await handlers.email.deliverBatch?.(rows, deliveries(subs), ctx);
    await handlers.email.deliverBatch?.(
      rows,
      deliveries(subs, {
        [UPDATE_ID]: makeUpdate({ message: "edited: root cause found" }),
      }),
      ctx,
    );

    const keys = vi
      .mocked(deps.sendEmailBatch)
      .mock.calls.map((c) => c[0].idempotencyKey);
    expect(keys[1]).toBe(keys[0]);
    expect(keys[2]).not.toBe(keys[0]);
  });

  test("sends the updates of one claim at most two at a time", async () => {
    let inFlight = 0;
    let peak = 0;
    const { deps, handlers } = makeDeps({
      sendEmailBatch: vi.fn(async () => {
        inFlight++;
        peak = Math.max(peak, inFlight);
        await new Promise((r) => setTimeout(r, 1));
        inFlight--;
        return { ok: true as const };
      }),
    });
    const updates: Record<number, PageUpdate> = {};
    const rows = [];
    for (let i = 0; i < 5; i++) {
      updates[100 + i] = makeUpdate({ updateId: 100 + i });
      rows.push(deliveryRow(i + 1, 1, pageUpdateEmail.kind, 100 + i));
    }
    const outcomes = await handlers.email.deliverBatch?.(
      rows,
      deliveries([makeSub(1)], updates),
      ctx,
    );
    expect(deps.sendEmailBatch).toHaveBeenCalledTimes(5);
    expect(peak).toBe(2);
    expect(outcomes?.size).toBe(5);
  });

  test("gone, unsubscribed and unknown rows are skipped and not sent", async () => {
    const { deps, handlers } = makeDeps();
    const outcomes = await handlers.email.deliverBatch?.(
      [
        deliveryRow(1, 1),
        deliveryRow(2, 2),
        deliveryRow(3, 404),
        deliveryRow(4, 1, pageUpdateEmail.kind, 999),
        deliveryRow(5, 5),
      ],
      deliveries([
        makeSub(1),
        makeSub(2, { unsubscribedAt: new Date() }),
        makeSub(5, { token: undefined }),
      ]),
      ctx,
    );
    expect(outcomes?.get(1)).toEqual({ status: "delivered" });
    expect(outcomes?.get(2)).toEqual({
      status: "skipped",
      reason: "unsubscribed",
    });
    expect(outcomes?.get(3)).toEqual({
      status: "skipped",
      reason: "subscriber_gone",
    });
    expect(outcomes?.get(4)).toEqual({
      status: "skipped",
      reason: "update_gone",
    });
    expect(outcomes?.get(5)).toEqual({
      status: "skipped",
      reason: "no_email_or_token",
    });
    expect(deps.sendEmailBatch).toHaveBeenCalledOnce();
    expect(
      vi.mocked(deps.sendEmailBatch).mock.calls[0][0].subscriptions,
    ).toHaveLength(1);
  });

  test("nothing to send makes no call", async () => {
    const { deps, handlers } = makeDeps();
    const outcomes = await handlers.email.deliverBatch?.(
      [deliveryRow(1, 404)],
      deliveries([]),
      ctx,
    );
    expect(deps.sendEmailBatch).not.toHaveBeenCalled();
    expect(outcomes?.size).toBe(1);
  });

  test("a retryable failure throws with the provider code", async () => {
    const { handlers } = makeDeps({
      sendEmailBatch: vi.fn(async () => ({
        ok: false as const,
        code: "rate_limit_exceeded",
        retryable: true,
      })),
    });
    await expect(
      handlers.email.deliverBatch?.(
        [deliveryRow(1, 1)],
        deliveries([makeSub(1)]),
        ctx,
      ),
    ).rejects.toThrow("resend: rate_limit_exceeded");
  });

  test("a non-retryable failure is dead, with the code and no address", async () => {
    const { handlers } = makeDeps({
      sendEmailBatch: vi.fn(async () => ({
        ok: false as const,
        code: "validation_error",
        retryable: false,
      })),
    });
    const outcomes = await handlers.email.deliverBatch?.(
      [deliveryRow(1, 1), deliveryRow(2, 2)],
      deliveries([makeSub(1), makeSub(2)]),
      ctx,
    );
    for (const outcome of outcomes?.values() ?? []) {
      expect(outcome).toEqual({
        status: "dead",
        error: "resend: validation_error",
      });
    }
    expect(outcomes?.size).toBe(2);
  });

  test("past the timeout no further update is sent; its rows retry", async () => {
    const controller = new AbortController();
    const send = vi.fn<PageUpdateHandlerDeps["sendEmailBatch"]>(async () => {
      await Promise.resolve();
      controller.abort();
      return { ok: true };
    });
    const { handlers } = makeDeps({ sendEmailBatch: send });
    const updates: Record<number, PageUpdate> = {};
    const rows = [];
    for (let i = 0; i < 4; i++) {
      updates[100 + i] = makeUpdate({ updateId: 100 + i });
      rows.push(deliveryRow(i + 1, 1, pageUpdateEmail.kind, 100 + i));
    }
    const outcomes = await handlers.email.deliverBatch?.(
      rows,
      deliveries([makeSub(1)], updates),
      { signal: controller.signal },
    );
    // the two started before the abort finish; nothing starts after it
    expect(send).toHaveBeenCalledTimes(2);
    expect(send.mock.calls[0]?.[0].signal).toBe(controller.signal);
    expect(outcomes?.size).toBe(2);
    expect(outcomes?.has(3)).toBe(false);
    expect(outcomes?.has(4)).toBe(false);
  });

  describe("near the timeout", () => {
    afterEach(() => {
      vi.useRealTimers();
    });

    const twoUpdates = () => ({
      rows: [
        deliveryRow(1, 1),
        deliveryRow(2, 2),
        deliveryRow(3, 1, pageUpdateEmail.kind, 8),
      ],
      loaded: deliveries([makeSub(1), makeSub(2)], {
        [UPDATE_ID]: makeUpdate(),
        8: makeUpdate({ updateId: 8 }),
      }),
    });

    test("returns the groups that completed when another hangs", async () => {
      vi.useFakeTimers();
      const send = vi
        .fn<PageUpdateHandlerDeps["sendEmailBatch"]>()
        .mockResolvedValueOnce({ ok: true })
        .mockImplementationOnce(() => new Promise(() => {}));
      const { handlers } = makeDeps({ sendEmailBatch: send });
      const timeoutMs = handlers.email.timeoutMs ?? 0;
      const { rows, loaded } = twoUpdates();

      let outcomes: Map<number, DeliveryOutcome> | undefined;
      const pending = handlers.email.deliverBatch?.(rows, loaded, ctx);
      void pending?.then((value) => {
        outcomes = value;
      });

      await vi.advanceTimersByTimeAsync(timeoutMs - 2_000);
      expect(outcomes).toBeUndefined();
      // it returns before the engine's timeout would discard the claim
      await vi.advanceTimersByTimeAsync(1_999);
      expect(outcomes).toEqual(
        new Map([
          [1, { status: "delivered" }],
          [2, { status: "delivered" }],
        ]),
      );
      expect(outcomes?.has(3)).toBe(false);
    });

    test("no group starts past the start cutoff", async () => {
      vi.useFakeTimers();
      const updates: Record<number, PageUpdate> = {};
      const rows = [];
      for (let i = 0; i < 3; i++) {
        updates[100 + i] = makeUpdate({ updateId: 100 + i });
        rows.push(deliveryRow(i + 1, 1, pageUpdateEmail.kind, 100 + i));
      }
      const send = vi
        .fn<PageUpdateHandlerDeps["sendEmailBatch"]>()
        .mockImplementationOnce(
          () =>
            new Promise((resolve) =>
              setTimeout(() => resolve({ ok: true }), 14_000),
            ),
        )
        .mockImplementationOnce(() => new Promise(() => {}))
        .mockResolvedValue({ ok: true });
      const { handlers } = makeDeps({ sendEmailBatch: send });

      const pending = handlers.email.deliverBatch?.(
        rows,
        deliveries([makeSub(1)], updates),
        ctx,
      );
      await vi.advanceTimersByTimeAsync(handlers.email.timeoutMs ?? 0);
      const outcomes = await pending;
      expect(send).toHaveBeenCalledTimes(2);
      expect(outcomes).toEqual(new Map([[1, { status: "delivered" }]]));
    });

    test("throws when nothing completed", async () => {
      vi.useFakeTimers();
      const { handlers } = makeDeps({
        sendEmailBatch: vi.fn(() => new Promise<never>(() => {})),
      });
      const { rows, loaded } = twoUpdates();
      const pending = handlers.email.deliverBatch?.(rows, loaded, ctx);
      const assertion = expect(pending).rejects.toThrow(
        "resend: no batch completed in time",
      );
      await vi.advanceTimersByTimeAsync(handlers.email.timeoutMs ?? 0);
      await assertion;
    });
  });

  test("a row of a deleted update whose id was reused is skipped, not sent the new one", async () => {
    const { deps, handlers } = makeDeps();
    const stale = row<PageUpdateDeliveryPayload>(
      1,
      pageUpdateEmail.kind,
      { type: "status_report_update", updateId: UPDATE_ID, subscriberId: 1 },
      pageUpdateSubjectKey(
        "status_report_update",
        UPDATE_ID,
        new Date(CREATED_AT.getTime() - 60_000),
      ),
    );
    const outcomes = await handlers.email.deliverBatch?.(
      [stale],
      deliveries([makeSub(1)]),
      ctx,
    );
    expect(outcomes?.get(1)).toEqual({
      status: "skipped",
      reason: "update_gone",
    });
    expect(deps.sendEmailBatch).not.toHaveBeenCalled();
  });

  test("a subscriber that now belongs to another page is skipped", async () => {
    const { deps, handlers } = makeDeps();
    const outcomes = await handlers.email.deliverBatch?.(
      [deliveryRow(1, 1)],
      deliveries([makeSub(1, { pageId: 2 })]),
      ctx,
    );
    expect(outcomes?.get(1)).toEqual({
      status: "skipped",
      reason: "page_changed",
    });
    expect(deps.sendEmailBatch).not.toHaveBeenCalled();
  });

  test("one update failing leaves the other's rows delivered and its own to retry", async () => {
    const send = vi
      .fn<PageUpdateHandlerDeps["sendEmailBatch"]>()
      .mockResolvedValueOnce({ ok: true })
      .mockResolvedValueOnce({
        ok: false,
        code: "internal_server_error",
        retryable: true,
      });
    const { handlers } = makeDeps({ sendEmailBatch: send });
    const outcomes = await handlers.email.deliverBatch?.(
      [deliveryRow(1, 1), deliveryRow(2, 2, pageUpdateEmail.kind, 8)],
      deliveries([makeSub(1), makeSub(2)], {
        [UPDATE_ID]: makeUpdate(),
        8: makeUpdate({ updateId: 8 }),
      }),
      ctx,
    );
    expect(outcomes?.get(1)).toEqual({ status: "delivered" });
    // missing from the map: a retry
    expect(outcomes?.has(2)).toBe(false);
  });
});

describe("webhook", () => {
  const hook = makeSub(4, {
    channelType: "webhook",
    email: undefined,
    token: "tok",
    webhookUrl: "https://hooks.example.com/secret-path",
  });
  const hookRow = deliveryRow(20, 4, pageUpdateWebhook.kind);

  async function deliverWith(error?: unknown): Promise<DeliveryOutcome> {
    const { handlers } = makeDeps({
      sendWebhook: vi.fn(async () => {
        if (error) throw error;
      }),
    });
    const outcome = await handlers.webhook.deliver?.(
      hookRow,
      deliveries([hook]),
      ctx,
    );
    if (!outcome) throw new Error("no deliver");
    return outcome;
  }

  test("posts once with the row's dedup key and the claim's signal", async () => {
    const { deps, handlers } = makeDeps();
    const outcome = await handlers.webhook.deliver?.(
      hookRow,
      deliveries([hook]),
      ctx,
    );
    expect(outcome).toEqual({ status: "delivered" });
    expect(deps.sendWebhook).toHaveBeenCalledExactlyOnceWith({
      subscription: hook,
      pageUpdate: makeUpdate(),
      idempotencyKey: "dedup-20",
      signal,
    });
  });

  test.each([
    [500, "webhook: HTTP 500"],
    [503, "webhook: HTTP 503"],
    [429, "webhook: HTTP 429"],
  ])("%i throws so the row retries", async (status, message) => {
    await expect(
      deliverWith(new WebhookSendError("x", { httpStatus: status })),
    ).rejects.toThrow(message);
  });

  test("a network error or timeout throws", async () => {
    await expect(
      deliverWith(new WebhookSendError("Webhook request failed")),
    ).rejects.toThrow("webhook: Webhook request failed");
  });

  test.each([400, 404, 410])("%i is dead with the status", async (status) => {
    expect(
      await deliverWith(new WebhookSendError("x", { httpStatus: status })),
    ).toEqual({ status: "dead", error: `webhook: HTTP ${status}` });
  });

  test("a URL that may not be fetched is dead, and the URL is not stored", async () => {
    const outcome = await deliverWith(
      new WebhookSendError("Webhook URL is not allowed", { permanent: true }),
    );
    expect(outcome).toEqual({
      status: "dead",
      error: "webhook: Webhook URL is not allowed",
    });
  });

  test("an unknown error throws without its message", async () => {
    await expect(
      deliverWith(new Error("connect ECONNREFUSED https://hooks.example.com")),
    ).rejects.toThrow(/^webhook: delivery failed$/);
  });

  test("gone subscriber or update is skipped and nothing is posted", async () => {
    const { deps, handlers } = makeDeps();
    expect(
      await handlers.webhook.deliver?.(hookRow, deliveries([]), ctx),
    ).toEqual({ status: "skipped", reason: "subscriber_gone" });
    expect(
      await handlers.webhook.deliver?.(hookRow, deliveries([hook], {}), ctx),
    ).toEqual({ status: "skipped", reason: "update_gone" });
    expect(deps.sendWebhook).not.toHaveBeenCalled();
  });
});

describe("slack", () => {
  const channel = makeSub(5, {
    channelType: "slack",
    email: undefined,
    slackChannelId: "C1",
    channelConfig: JSON.stringify({ teamId: "T1", channelId: "C1" }),
  });
  const slackRow = deliveryRow(30, 5, pageUpdateSlack.kind);

  async function deliverWith(
    result: Awaited<ReturnType<PageUpdateHandlerDeps["sendSlack"]>>,
  ) {
    const { handlers } = makeDeps({ sendSlack: vi.fn(async () => result) });
    return handlers.slack.deliver?.(slackRow, deliveries([channel]), ctx);
  }

  test("delivered, and a post an earlier attempt made counts as delivered", async () => {
    expect(await deliverWith({ status: "delivered" })).toEqual({
      status: "delivered",
    });
    // the reply went out; only the root re-render found the token revoked
    expect(
      await deliverWith({ status: "delivered", tokenInvalid: "token_revoked" }),
    ).toEqual({ status: "delivered" });
    expect(await deliverWith({ status: "duplicate" })).toEqual({
      status: "delivered",
    });
  });

  test("channel gone and token revoked are dead with Slack's code", async () => {
    expect(
      await deliverWith({ status: "channel_gone", code: "channel_not_found" }),
    ).toEqual({ status: "dead", error: "slack: channel_not_found" });
    expect(
      await deliverWith({ status: "token_invalid", code: "token_revoked" }),
    ).toEqual({ status: "dead", error: "slack: token_revoked" });
    expect(await deliverWith({ status: "no_token" })).toEqual({
      status: "dead",
      error: "slack: no bot token for team",
    });
  });

  test("any other failure throws", async () => {
    await expect(
      deliverWith({ status: "failed", code: "ratelimited" }),
    ).rejects.toThrow("slack: ratelimited");
    await expect(deliverWith({ status: "failed" })).rejects.toThrow(
      "slack: request failed",
    );
  });

  test("an unsubscribed channel is skipped and not posted to", async () => {
    const { deps, handlers } = makeDeps();
    expect(
      await handlers.slack.deliver?.(
        slackRow,
        deliveries([{ ...channel, unsubscribedAt: new Date() }]),
        ctx,
      ),
    ).toEqual({ status: "skipped", reason: "unsubscribed" });
    expect(deps.sendSlack).not.toHaveBeenCalled();
  });
});

describe("onDead", () => {
  test("reports every dead entry, one whose payload failed to parse too", async () => {
    const { deps, handlers } = makeDeps();
    const { payload, ...rest } = deliveryRow(1, 1);
    const entries = [
      {
        row: { ...rest, payload },
        payload,
        error: "resend: validation_error",
      },
      {
        row: { ...rest, id: 2, payload: { garbage: true } },
        payload: null,
        error: "invalid payload",
      },
    ];
    await handlers.email.onDead?.(entries);
    await handlers.fanout.onDead?.([]);
    expect(deps.reportDead).toHaveBeenCalledWith(entries);
  });
});

describe("reportDeadToSentry", () => {
  test("one event per kind and workspace, with the count and a sample; a log line per row", () => {
    sentry.captureException.mockClear();
    const entries = [];
    for (let id = 1; id <= 1_000; id++) {
      const { payload, ...rest } = deliveryRow(id, id);
      entries.push({
        row: { ...rest, workspaceId: id <= 998 ? 1 : 2, payload },
        payload,
        error: "resend: validation_error",
      });
    }
    const { payload, ...rest } = deliveryRow(1_001, 1, pageUpdateWebhook.kind);
    entries.push({
      row: { ...rest, kind: pageUpdateWebhook.kind, payload },
      payload,
      error: "webhook: HTTP 410",
    });

    reportDeadToSentry(entries);

    expect(sentry.captureException).toHaveBeenCalledTimes(3);
    const events = sentry.captureException.mock.calls.map((call) => call[1]);
    expect(events[0]).toEqual({
      tags: { kind: pageUpdateEmail.kind, workspace_id: "1" },
      extra: {
        count: 998,
        sample_outbox_ids: [1, 2, 3, 4, 5],
        sample_final_errors: Array(5).fill("resend: validation_error"),
      },
    });
    expect(events[1]?.tags).toEqual({
      kind: pageUpdateEmail.kind,
      workspace_id: "2",
    });
    expect(events[1]?.extra.count).toBe(2);
    expect(events[2]?.tags.kind).toBe(pageUpdateWebhook.kind);
    expect(events[2]?.extra.count).toBe(1);
  });
});
