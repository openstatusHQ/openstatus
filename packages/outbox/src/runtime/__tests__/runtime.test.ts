import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { z } from "zod";

import type {
  DeliveryOutcome,
  Handler,
  KindDefinition,
  OutboxLogger,
  Store,
} from "../../types";
import { createOutboxEngine } from "../engine";
import { backoffMs, laneWorstCaseMs, leaseSeconds } from "../timing";
import { createMemoryStore } from "./memory-store";

const START = Date.UTC(2026, 11, 14, 12, 0, 0);

const payloadSchema = z.object({ n: z.number() });
type Payload = z.infer<typeof payloadSchema>;

function kind(
  name: string,
  lane: string,
  retentionDays = 7,
): KindDefinition<Payload> {
  return {
    kind: name,
    lane,
    payload: payloadSchema,
    deadlineSeconds: 300,
    retentionDays,
  };
}

const alertKind = kind("test.alert", "alerts");
const hookKind = kind("test.hook", "hooks");
const pollKind = kind("test.poll", "subscribers");

const LANES = {
  alerts: { batch: 20, concurrency: 5 },
  subscribers: { batch: 100, concurrency: 2, pollMs: 5_000 },
  hooks: { batch: 50, concurrency: 10 },
};

function makeLogger() {
  return {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  } satisfies OutboxLogger;
}

function setup(options: { random?: () => number; store?: Store } = {}) {
  const memory = createMemoryStore(() => Date.now());
  const logger = makeLogger();
  const outbox = createOutboxEngine({
    store: options.store ?? memory.store,
    workerId: "worker-1",
    lanes: LANES,
    logger,
    now: () => Date.now(),
    random: options.random ?? (() => 0),
  });
  return { ...memory, outbox, logger };
}

const delivered: DeliveryOutcome = { status: "delivered" };

function deferred<T>() {
  let resolve: (value: T) => void = () => {};
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

/** Lets pending promise callbacks run without moving the clock. */
async function flush(): Promise<void> {
  await vi.advanceTimersByTimeAsync(0);
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(START);
});

afterEach(() => {
  vi.useRealTimers();
});

describe("handle", () => {
  test("rejects a duplicate kind, an unknown lane and a bad handler", () => {
    const { outbox } = setup();
    outbox.handle(alertKind, { deliver: async () => delivered });

    expect(() =>
      outbox.handle(alertKind, { deliver: async () => delivered }),
    ).toThrow(/already has a handler/);
    expect(() =>
      outbox.handle(kind("x", "nowhere"), { deliver: async () => delivered }),
    ).toThrow(/not configured/);
    expect(() => outbox.handle(kind("y", "alerts"), {})).toThrow(/exactly one/);
    expect(() =>
      outbox.handle(kind("z", "alerts"), {
        deliver: async () => delivered,
        deliverBatch: async () => new Map(),
      }),
    ).toThrow(/exactly one/);
  });
});

describe("drain", () => {
  test("delivers a row and settles it", async () => {
    const { outbox, insert, rows, calls } = setup();
    const deliver = vi.fn(async (_row: { id: number }) => delivered);
    outbox.handle(alertKind, { deliver });
    const row = insert({ kind: alertKind.kind, payload: { n: 1 } });

    const summary = await outbox.drain("alerts");

    expect(summary).toMatchObject({
      claimed: 1,
      delivered: 1,
      dead: 0,
      retried: 0,
    });
    expect(deliver).toHaveBeenCalledTimes(1);
    expect(deliver.mock.calls[0]?.[0]).toMatchObject({
      id: row.id,
      payload: { n: 1 },
    });
    expect(rows.get(row.id)).toMatchObject({
      deliveryStatus: "settled",
      outcome: "delivered",
      lockedUntil: null,
    });
    expect(calls).toEqual(["claim", "settleDelivered"]);
  });

  test("sizes the lease of a deliver lane from batch, concurrency and the largest timeout", async () => {
    const claim = vi.fn<Store["claim"]>(async () => []);
    const { store } = createMemoryStore();
    const { outbox } = setup({ store: { ...store, claim } });
    outbox.handle(alertKind, {
      timeoutMs: 2_000,
      deliver: async () => delivered,
    });
    outbox.handle(kind("test.slow", "alerts"), {
      timeoutMs: 10_000,
      deliver: async () => delivered,
    });

    await outbox.drain("alerts");

    // ceil(20 / 5) waves × 10 s + 5 s slack
    expect(claim).toHaveBeenCalledWith({
      workerId: "worker-1",
      kinds: ["test.alert", "test.slow"],
      limit: 20,
      leaseSeconds: 45,
    });
    expect(
      leaseSeconds(
        laneWorstCaseMs({
          batch: 20,
          concurrency: 5,
          kinds: [{ timeoutMs: 10_000, batched: false, hasLoad: false }],
        }),
      ),
    ).toBe(45);
  });

  test("a deliverBatch kind costs one call per claim, not one per row", async () => {
    const claim = vi.fn<Store["claim"]>(async () => []);
    const { store } = createMemoryStore();
    const { outbox } = setup({ store: { ...store, claim } });
    // subscribers: batch 100, concurrency 2
    outbox.handle(pollKind, {
      timeoutMs: 15_000,
      deliverBatch: async () => new Map(),
    });

    await outbox.drain("subscribers");

    // 1 × 15 s + 5 s slack, not ceil(100 / 2) × 15 s
    expect(claim).toHaveBeenCalledWith(
      expect.objectContaining({ limit: 100, leaseSeconds: 20 }),
    );
  });

  test("a lane mixing both shapes sizes every wave by its slowest kind", async () => {
    const claim = vi.fn<Store["claim"]>(async () => []);
    const { store } = createMemoryStore();
    const { outbox } = setup({ store: { ...store, claim } });
    // hooks: batch 50, concurrency 10
    outbox.handle(hookKind, {
      timeoutMs: 60_000,
      deliverBatch: async () => new Map(),
    });
    outbox.handle(kind("test.hook2", "hooks"), {
      timeoutMs: 4_000,
      deliver: async () => delivered,
    });

    await outbox.drain("hooks");

    // The batch call shares the pool with up to 50 deliver calls, so it can
    // start in the last wave: ceil(50 / 10) waves × 60 s + 5 s slack.
    expect(claim).toHaveBeenCalledWith(
      expect.objectContaining({ leaseSeconds: 305 }),
    );

    claim.mockClear();
    const { outbox: second } = setup({ store: { ...store, claim } });
    second.handle(hookKind, {
      timeoutMs: 10_000,
      deliverBatch: async () => new Map(),
    });
    second.handle(kind("test.hook2", "hooks"), {
      timeoutMs: 4_000,
      deliver: async () => delivered,
    });

    await second.drain("hooks");

    // 5 waves × 10 s + 5 s slack
    expect(claim).toHaveBeenCalledWith(
      expect.objectContaining({ leaseSeconds: 55 }),
    );
  });

  test("batch-only lanes count one task per kind, and a load adds a timeout", async () => {
    const claim = vi.fn<Store["claim"]>(async () => []);
    const { store } = createMemoryStore();
    const { outbox } = setup({ store: { ...store, claim } });
    // hooks: batch 50, concurrency 10; three batch kinds fit in one wave
    for (const name of ["test.b1", "test.b2", "test.b3"]) {
      outbox.handle(kind(name, "hooks"), {
        timeoutMs: 8_000,
        deliverBatch: async () => new Map(),
      });
    }
    outbox.handle(kind("test.b4", "hooks"), {
      timeoutMs: 8_000,
      load: async () => undefined,
      deliverBatch: async () => new Map(),
    });

    await outbox.drain("hooks");

    // 1 wave × 8 s + 8 s for the load + 5 s slack
    expect(claim).toHaveBeenCalledWith(
      expect.objectContaining({ leaseSeconds: 21 }),
    );
    // Two batch kinds on a lane of concurrency 1 run one after the other.
    expect(
      laneWorstCaseMs({
        batch: 10,
        concurrency: 1,
        kinds: [
          { timeoutMs: 5_000, batched: true, hasLoad: false },
          { timeoutMs: 5_000, batched: true, hasLoad: false },
        ],
      }),
    ).toBe(10_000);
  });

  test("loads once per kind for the whole claim", async () => {
    const { outbox, insert } = setup();
    const load = vi.fn(async (rows: { id: number }[]) => rows.length);
    const seen: number[] = [];
    outbox.handle(alertKind, {
      load,
      deliver: async (_row, deps) => {
        seen.push(deps);
        return delivered;
      },
    });
    insert({ kind: alertKind.kind, payload: { n: 1 } });
    insert({ kind: alertKind.kind, payload: { n: 2 } });
    insert({ kind: alertKind.kind, payload: { n: 3 } });

    await outbox.drain("alerts");

    expect(load).toHaveBeenCalledTimes(1);
    expect(seen).toEqual([3, 3, 3]);
  });

  test("a skipped outcome settles the row without a delivery", async () => {
    const { outbox, insert, rows } = setup();
    outbox.handle(alertKind, {
      deliver: async () => ({
        status: "skipped",
        reason: "sms-quota-exceeded",
      }),
    });
    const row = insert({ kind: alertKind.kind, payload: { n: 1 } });

    const summary = await outbox.drain("alerts");

    expect(summary.skipped).toBe(1);
    expect(rows.get(row.id)).toMatchObject({
      deliveryStatus: "settled",
      outcome: "skipped",
      lastError: "sms-quota-exceeded",
    });
  });

  test("a dead outcome dead-letters the row and calls onDead", async () => {
    const { outbox, insert, rows, deadLetters } = setup();
    const onDead = vi.fn();
    outbox.handle(alertKind, {
      deliver: async () => ({
        status: "dead",
        error: "monitor no longer exists",
      }),
      onDead,
    });
    const row = insert({ kind: alertKind.kind, payload: { n: 1 } });

    const summary = await outbox.drain("alerts");

    expect(summary.dead).toBe(1);
    expect(rows.has(row.id)).toBe(false);
    expect(deadLetters[0]?.error).toBe("monitor no longer exists");
    expect(onDead).toHaveBeenCalledWith([
      expect.objectContaining({
        error: "monitor no longer exists",
        row: expect.objectContaining({ id: row.id }),
        payload: { n: 1 },
      }),
    ]);
  });

  test("claims only the oldest pending row per ordering key", async () => {
    const { outbox, insert } = setup();
    const deliver = vi.fn(async (_row: { id: number }) => delivered);
    outbox.handle(alertKind, { deliver });
    const first = insert({
      kind: alertKind.kind,
      payload: { n: 1 },
      orderingKey: "ch",
    });
    insert({ kind: alertKind.kind, payload: { n: 2 }, orderingKey: "ch" });

    const once = await outbox.drain("alerts");
    expect(once.claimed).toBe(1);
    expect(deliver.mock.calls[0]?.[0]).toMatchObject({ id: first.id });

    const twice = await outbox.drain("alerts");
    expect(twice.claimed).toBe(1);
  });

  test("passes settleStatements to the settle of its kind", async () => {
    const { outbox, insert, settleCalls } = setup();
    const statement = { marker: "trigger" } as never;
    const settleStatements = vi.fn(() => [statement]);
    outbox.handle(alertKind, {
      deliver: async () => delivered,
      settleStatements,
    });
    const a = insert({ kind: alertKind.kind, payload: { n: 1 } });
    const b = insert({ kind: alertKind.kind, payload: { n: 2 } });

    await outbox.drain("alerts");

    expect(settleStatements).toHaveBeenCalledWith([
      expect.objectContaining({ id: a.id }),
      expect.objectContaining({ id: b.id }),
    ]);
    expect(settleCalls).toEqual([{ ids: [a.id, b.id], extra: [statement] }]);
  });

  test("a payload that does not parse is a dead letter", async () => {
    const { outbox, insert, deadLetters } = setup();
    const deliver = vi.fn(async (_row: { id: number }) => delivered);
    const onDead = vi.fn();
    outbox.handle(alertKind, { deliver, onDead });
    const bad = insert({ kind: alertKind.kind, payload: { n: "nope" } });
    insert({ kind: alertKind.kind, payload: { n: 2 } });

    const summary = await outbox.drain("alerts");

    expect(summary).toMatchObject({ claimed: 2, delivered: 1, dead: 1 });
    expect(deliver).toHaveBeenCalledTimes(1);
    expect(deadLetters[0]?.row.id).toBe(bad.id);
    expect(deadLetters[0]?.error).toMatch(/payload did not parse/);
    // The hook still hears of it, with the raw row and no parsed payload.
    expect(onDead).toHaveBeenCalledWith([
      expect.objectContaining({
        row: expect.objectContaining({ id: bad.id, payload: { n: "nope" } }),
        payload: null,
        error: expect.stringMatching(/payload did not parse/),
      }),
    ]);
  });
});

describe("retry", () => {
  test("a throw is handed back with its backoff recorded", async () => {
    const { outbox, insert, rows } = setup({ random: () => 0 });
    outbox.handle(alertKind, {
      deliver: async () => {
        throw new Error("provider down");
      },
    });
    const row = insert({ kind: alertKind.kind, payload: { n: 1 } });

    const summary = await outbox.drain("alerts");

    // attempts is 1 after the claim: ceiling 2s, jitter 0 → 1s.
    expect(summary).toMatchObject({ retried: 1, dead: 0, nextRetryMs: 1_000 });
    expect(rows.get(row.id)).toMatchObject({
      deliveryStatus: "pending",
      attempts: 1,
      lockedBy: null,
      lockedUntil: null,
      lastError: "provider down",
      nextAttemptAt: Math.ceil((START + 1_000) / 1000),
    });

    // The backoff is the claim predicate: nothing is claimable until it ends.
    expect((await outbox.drain("alerts")).claimed).toBe(0);
  });

  test("the jittered backoff is capped at 30s", async () => {
    const { outbox, insert } = setup({ random: () => 1 });
    outbox.handle(alertKind, {
      deliver: async () => {
        throw new Error("down");
      },
    });
    insert({
      kind: alertKind.kind,
      payload: { n: 1 },
      attempts: 9,
      deadlineAt: START / 1000 + 3600,
    });

    const summary = await outbox.drain("alerts");
    expect(summary.nextRetryMs).toBe(30_000);
  });

  const slowKind: KindDefinition<Payload> = {
    ...kind("test.slow", "alerts"),
    backoff: { baseSeconds: 60, capSeconds: 4 * 60 * 60 },
  };
  const failing = {
    deliver: async (): Promise<DeliveryOutcome> => {
      throw new Error("endpoint down");
    },
  };

  test("a kind's own backoff sets the wait", async () => {
    const { outbox, insert, rows } = setup({ random: () => 0 });
    outbox.handle(slowKind, failing);
    const row = insert({ kind: slowKind.kind, payload: { n: 1 } });

    const summary = await outbox.drain("alerts");

    // attempts is 1 after the claim: ceiling 120s, jitter 0 → 60s.
    expect(summary).toMatchObject({ retried: 1, nextRetryMs: 60_000 });
    expect(rows.get(row.id)).toMatchObject({
      deliveryStatus: "pending",
      nextAttemptAt: START / 1000 + 60,
    });
  });

  test("a kind's own backoff is capped at its capSeconds", async () => {
    const { outbox, insert } = setup({ random: () => 1 });
    outbox.handle(slowKind, failing);
    insert({
      kind: slowKind.kind,
      payload: { n: 1 },
      attempts: 20,
      deadlineAt: START / 1000 + 24 * 60 * 60,
    });

    const summary = await outbox.drain("alerts");
    expect(summary.nextRetryMs).toBe(4 * 60 * 60 * 1000);
  });

  test("a kind's own backoff decides when a retry is past the deadline", async () => {
    const { outbox, insert, deadLetters } = setup({ random: () => 0 });
    outbox.handle(slowKind, failing);
    // The default backoff (1s) would retry; this kind's 60s lands past it.
    insert({
      kind: slowKind.kind,
      payload: { n: 1 },
      deadlineAt: START / 1000 + 30,
    });

    const summary = await outbox.drain("alerts");
    expect(summary).toMatchObject({ dead: 1, retried: 0 });
    expect(deadLetters[0]?.error).toContain("endpoint down");
  });

  test("the default backoff is unchanged: 1s doubling, capped at 30s", () => {
    for (let attempt = 0; attempt < 12; attempt++) {
      const ceiling = Math.min(1000 * 2 ** attempt, 30_000);
      expect(backoffMs(attempt, () => 0)).toBe(ceiling / 2);
      expect(backoffMs(attempt, () => 1)).toBe(ceiling);
    }
  });

  test("a retry that would land past the deadline is a dead letter", async () => {
    const { outbox, insert, rows, deadLetters } = setup();
    outbox.handle(alertKind, {
      deliver: async () => {
        throw new Error("provider down");
      },
    });
    // attempts 10 → backoff ≥ 15s, deadline in 10s.
    const row = insert({
      kind: alertKind.kind,
      payload: { n: 1 },
      attempts: 10,
      deadlineAt: START / 1000 + 10,
    });

    const summary = await outbox.drain("alerts");

    expect(summary).toMatchObject({ dead: 1, retried: 0 });
    expect(rows.has(row.id)).toBe(false);
    expect(deadLetters[0]?.error).toContain("provider down");
  });

  test("a hanging handler is bounded by its timeout and its signal aborts", async () => {
    const { outbox, insert } = setup();
    let signal: AbortSignal | undefined;
    outbox.handle(alertKind, {
      timeoutMs: 100,
      deliver: (_row, _deps, ctx) => {
        signal = ctx.signal;
        return new Promise<DeliveryOutcome>(() => {});
      },
    });
    insert({ kind: alertKind.kind, payload: { n: 1 } });

    const drain = outbox.drain("alerts");
    await vi.advanceTimersByTimeAsync(100);
    const summary = await drain;

    expect(summary.retried).toBe(1);
    expect(signal?.aborted).toBe(true);
  });

  test("a lapsed lease lets another worker take the row over", async () => {
    const { outbox, insert, rows } = setup();
    outbox.handle(alertKind, { deliver: async () => delivered });
    const row = insert({
      kind: alertKind.kind,
      payload: { n: 1 },
      attempts: 1,
      lockedBy: "dead-worker",
      lockedUntil: START / 1000 - 1,
    });

    const summary = await outbox.drain("alerts");

    expect(summary.delivered).toBe(1);
    expect(rows.get(row.id)).toMatchObject({
      deliveryStatus: "settled",
      attempts: 2,
    });
  });

  test("a live lease is left alone", async () => {
    const { outbox, insert, rows } = setup();
    outbox.handle(alertKind, { deliver: async () => delivered });
    const row = insert({
      kind: alertKind.kind,
      payload: { n: 1 },
      attempts: 1,
      lockedBy: "peer-worker",
      lockedUntil: START / 1000 + 60,
    });

    const summary = await outbox.drain("alerts");

    expect(summary.claimed).toBe(0);
    expect(rows.get(row.id)).toMatchObject({
      lockedBy: "peer-worker",
      deliveryStatus: "pending",
    });
  });

  test("a lane without a poll wakes itself when the backoff ends", async () => {
    const { outbox, insert, rows } = setup();
    let fail = true;
    outbox.handle(alertKind, {
      deliver: async () => {
        if (fail) throw new Error("once");
        return delivered;
      },
    });
    const row = insert({ kind: alertKind.kind, payload: { n: 1 } });

    outbox.start();
    outbox.wake("alerts");
    await flush();
    expect(rows.get(row.id)?.deliveryStatus).toBe("pending");

    fail = false;
    await vi.advanceTimersByTimeAsync(1_000);
    expect(rows.get(row.id)?.deliveryStatus).toBe("settled");

    await outbox.stop(0);
  });
});

describe("deliverBatch", () => {
  test("gets every row of its kind and settles each by its own outcome", async () => {
    const { outbox, insert, rows } = setup();
    const a = insert({ kind: hookKind.kind, payload: { n: 1 } });
    const b = insert({ kind: hookKind.kind, payload: { n: 2 } });
    const c = insert({ kind: hookKind.kind, payload: { n: 3 } });
    const d = insert({ kind: hookKind.kind, payload: { n: 4 } });
    const deliverBatch = vi.fn(
      async (_rows: unknown[]) =>
        new Map<number, DeliveryOutcome>([
          [a.id, { status: "delivered" }],
          [b.id, { status: "skipped", reason: "unsubscribed" }],
          [c.id, { status: "dead", error: "gone" }],
          // d is missing: a retry.
        ]),
    );
    outbox.handle(hookKind, { deliverBatch });

    const summary = await outbox.drain("hooks");

    expect(deliverBatch).toHaveBeenCalledTimes(1);
    expect(deliverBatch.mock.calls[0]?.[0]).toHaveLength(4);
    expect(summary).toMatchObject({
      delivered: 1,
      skipped: 1,
      dead: 1,
      retried: 1,
    });
    expect(rows.get(a.id)?.outcome).toBe("delivered");
    expect(rows.get(b.id)?.outcome).toBe("skipped");
    expect(rows.has(c.id)).toBe(false);
    expect(rows.get(d.id)).toMatchObject({
      deliveryStatus: "pending",
      lastError: "no outcome returned for row",
    });
  });

  test("a throw retries every row of the batch", async () => {
    const { outbox, insert } = setup();
    insert({ kind: hookKind.kind, payload: { n: 1 } });
    insert({ kind: hookKind.kind, payload: { n: 2 } });
    outbox.handle(hookKind, {
      deliverBatch: async () => {
        throw new Error("provider 500");
      },
    });

    const summary = await outbox.drain("hooks");
    expect(summary.retried).toBe(2);
  });
});

describe("lanes", () => {
  test("each lane claims only its own attached kinds", async () => {
    const { outbox, insert, rows } = setup();
    const claim = vi.fn();
    const alert = insert({ kind: alertKind.kind, payload: { n: 1 } });
    const hook = insert({ kind: hookKind.kind, payload: { n: 2 } });
    outbox.handle(alertKind, {
      deliver: async () => (claim("alert"), delivered),
    });
    outbox.handle(hookKind, {
      deliver: async () => (claim("hook"), delivered),
    });

    const summary = await outbox.drain("alerts");

    expect(summary.claimed).toBe(1);
    expect(claim.mock.calls).toEqual([["alert"]]);
    expect(rows.get(alert.id)?.deliveryStatus).toBe("settled");
    expect(rows.get(hook.id)).toMatchObject({
      deliveryStatus: "pending",
      attempts: 0,
    });
  });

  test("a slow lane does not hold up another", async () => {
    const { outbox, insert, rows } = setup();
    const gate = deferred<DeliveryOutcome>();
    outbox.handle(hookKind, { timeoutMs: 60_000, deliver: () => gate.promise });
    outbox.handle(alertKind, { deliver: async () => delivered });
    insert({ kind: hookKind.kind, payload: { n: 1 } });
    const alert = insert({ kind: alertKind.kind, payload: { n: 2 } });

    outbox.start();
    outbox.wake("hooks");
    outbox.wake("alerts");
    await flush();

    expect(rows.get(alert.id)?.deliveryStatus).toBe("settled");
    gate.resolve(delivered);
    await flush();
    await outbox.stop(0);
  });

  test("kinds without a handler are left unclaimed", async () => {
    const { outbox, insert, rows } = setup();
    outbox.handle(alertKind, { deliver: async () => delivered });
    const stranger = insert({ kind: "test.unknown", payload: { n: 1 } });

    const summary = await outbox.drain();

    expect(summary.claimed).toBe(0);
    expect(rows.get(stranger.id)).toMatchObject({
      attempts: 0,
      lockedBy: null,
    });
  });

  test("an instance with no handlers makes no store call at all", async () => {
    const { store } = createMemoryStore();
    const touched: string[] = [];
    const spy = new Proxy(store, {
      get(target, key) {
        touched.push(String(key));
        return target[key as keyof Store];
      },
    });
    const { outbox } = setup({ store: spy });

    outbox.start();
    outbox.wake("alerts");
    outbox.wake("subscribers");
    await vi.advanceTimersByTimeAsync(60_000);
    await outbox.drain();
    await outbox.sweepExpired();
    await outbox.runRetention();
    await outbox.stop();

    expect(touched).toEqual([]);
  });

  test("a lane with no handler never queries while others do", async () => {
    const { outbox, calls, insert } = setup();
    outbox.handle(alertKind, { deliver: async () => delivered });
    insert({ kind: alertKind.kind, payload: { n: 1 } });

    outbox.start();
    await vi.advanceTimersByTimeAsync(30_000);
    // start drains `alerts` once; nothing else ever queries.
    expect(calls).toEqual(["claim", "settleDelivered"]);

    await outbox.drain("hooks");
    expect(calls).toEqual(["claim", "settleDelivered"]);
    await outbox.stop(0);
  });
});

describe("wake", () => {
  test("wakes during a running drain coalesce into one follow-up drain", async () => {
    const { outbox, insert, calls } = setup();
    const gate = deferred<DeliveryOutcome>();
    let first = true;
    outbox.handle(alertKind, {
      timeoutMs: 60_000,
      deliver: () => {
        if (first) {
          first = false;
          return gate.promise;
        }
        return Promise.resolve(delivered);
      },
    });
    insert({ kind: alertKind.kind, payload: { n: 1 } });

    outbox.start();
    outbox.wake("alerts");
    await flush();
    expect(calls.filter((c) => c === "claim")).toHaveLength(1);

    insert({ kind: alertKind.kind, payload: { n: 2 } });
    outbox.wake("alerts");
    outbox.wake("alerts");
    outbox.wake("alerts");
    gate.resolve(delivered);
    await flush();

    // The first drain, then exactly one follow-up.
    expect(calls.filter((c) => c === "claim")).toHaveLength(2);
    await outbox.stop(0);
  });

  test("a wake before start is held until start", async () => {
    const { outbox, insert, rows } = setup();
    outbox.handle(alertKind, { deliver: async () => delivered });
    const row = insert({ kind: alertKind.kind, payload: { n: 1 } });

    outbox.wake("alerts");
    await flush();
    expect(rows.get(row.id)?.deliveryStatus).toBe("pending");

    outbox.start();
    await flush();
    expect(rows.get(row.id)?.deliveryStatus).toBe("settled");
    await outbox.stop(0);
  });
});

describe("poll", () => {
  test("wakes the lane only when hasDue is true", async () => {
    const { outbox, insert, calls, rows } = setup();
    outbox.handle(pollKind, { deliver: async () => delivered });

    outbox.start();
    // start drains the lane once, then only the probe runs
    await vi.advanceTimersByTimeAsync(5_000);
    expect(calls).toEqual(["claim", "hasDue"]);

    await vi.advanceTimersByTimeAsync(5_000);
    expect(calls).toEqual(["claim", "hasDue", "hasDue"]);

    const row = insert({ kind: pollKind.kind, payload: { n: 1 } });
    await vi.advanceTimersByTimeAsync(5_000);
    expect(calls).toEqual([
      "claim",
      "hasDue",
      "hasDue",
      "hasDue",
      "claim",
      "settleDelivered",
    ]);
    expect(rows.get(row.id)?.deliveryStatus).toBe("settled");

    await outbox.stop(0);
    await vi.advanceTimersByTimeAsync(20_000);
    expect(calls.filter((c) => c === "hasDue")).toHaveLength(3);
  });

  test("a polled lane sets no retry timer", async () => {
    const { outbox, insert, calls } = setup();
    outbox.handle(pollKind, {
      deliver: async () => {
        throw new Error("down");
      },
    });
    insert({ kind: pollKind.kind, payload: { n: 1 } });

    outbox.start();
    await flush();
    expect(calls).toEqual(["claim", "reschedule"]);

    // Backoff is 1s; the poll (5s) is what finds the row again.
    await vi.advanceTimersByTimeAsync(4_000);
    expect(calls).toEqual(["claim", "reschedule"]);
    await outbox.stop(0);
  });
});

describe("stop", () => {
  test("keeps the lease of an in-flight row and releases the unstarted ones", async () => {
    const memory = createMemoryStore(() => Date.now());
    const outbox = createOutboxEngine({
      store: memory.store,
      workerId: "worker-1",
      lanes: { alerts: { batch: 20, concurrency: 1 } },
      now: () => Date.now(),
      random: () => 0,
    });
    const gate = deferred<DeliveryOutcome>();
    const deliver = vi.fn(() => gate.promise);
    outbox.handle(alertKind, { timeoutMs: 10_000, deliver });
    const sending = memory.insert({ kind: alertKind.kind, payload: { n: 1 } });
    const waiting = memory.insert({ kind: alertKind.kind, payload: { n: 2 } });

    const drain = outbox.drain("alerts");
    await flush();
    expect(deliver).toHaveBeenCalledTimes(1);

    // The grace expires while the first send is still outstanding.
    const stopped = outbox.stop(50);
    await vi.advanceTimersByTimeAsync(50);
    await stopped;

    const during = memory.rows.get(sending.id);
    expect(during?.lockedBy).toBe("worker-1");
    expect(during?.deliveryStatus).toBe("pending");
    expect(during?.lockedUntil).toBeLessThan(during?.deadlineAt ?? 0);
    expect(memory.rows.get(waiting.id)?.lockedBy).toBe(null);

    gate.resolve(delivered);
    const summary = await drain;

    expect(deliver).toHaveBeenCalledTimes(1);
    expect(summary).toMatchObject({ delivered: 1, released: 1 });
    expect(memory.rows.get(sending.id)?.deliveryStatus).toBe("settled");
    expect(memory.rows.get(waiting.id)).toMatchObject({
      deliveryStatus: "pending",
      lockedBy: null,
    });
  });

  test("stop keeps the leases of sent, unrecorded rows and releases unstarted ones", async () => {
    const memory = createMemoryStore(() => Date.now());
    const outbox = createOutboxEngine({
      store: memory.store,
      workerId: "worker-1",
      lanes: { alerts: { batch: 20, concurrency: 2 } },
      now: () => Date.now(),
      random: () => 0,
    });
    const slow = deferred<DeliveryOutcome>();
    const quick = deferred<DeliveryOutcome>();
    const deliver = vi.fn((row: { payload: Payload }) =>
      row.payload.n === 1 ? quick.promise : slow.promise,
    );
    outbox.handle(alertKind, { timeoutMs: 10_000, deliver });
    const sent = memory.insert({ kind: alertKind.kind, payload: { n: 1 } });
    const sending = memory.insert({ kind: alertKind.kind, payload: { n: 2 } });
    const waiting = memory.insert({ kind: alertKind.kind, payload: { n: 3 } });

    const drain = outbox.drain("alerts");
    await flush();
    expect(deliver).toHaveBeenCalledTimes(2);

    // Stopping first, then n=1 lands: its worker finds `stopping` and leaves
    // n=3 unstarted, while n=2 holds the pool and so the commit.
    const stopped = outbox.stop(50);
    quick.resolve(delivered);
    await flush();
    await vi.advanceTimersByTimeAsync(50);
    await stopped;

    // n=1 was sent: a peer must not take it while n=2 holds up the commit.
    expect(memory.rows.get(sent.id)).toMatchObject({
      deliveryStatus: "pending",
      lockedBy: "worker-1",
    });
    expect(memory.rows.get(sending.id)?.lockedBy).toBe("worker-1");
    expect(memory.rows.get(waiting.id)?.lockedBy).toBeNull();
    const peer = await memory.store.claim({
      workerId: "peer",
      kinds: [alertKind.kind],
      limit: 20,
      leaseSeconds: 30,
    });
    expect(peer.map((row) => row.id)).toEqual([waiting.id]);

    slow.resolve(delivered);
    const summary = await drain;
    expect(deliver).toHaveBeenCalledTimes(2);
    expect(summary).toMatchObject({ delivered: 2, released: 1 });
    expect(memory.rows.get(sent.id)?.outcome).toBe("delivered");
    expect(memory.rows.get(sending.id)?.outcome).toBe("delivered");
    // The drain does not release n=3 again: the peer's lease stands.
    expect(memory.rows.get(waiting.id)?.lockedBy).toBe("peer");
  });

  test("aborts the signal of a send still running past the grace", async () => {
    const { outbox, insert } = setup();
    let signal: AbortSignal | undefined;
    outbox.handle(alertKind, {
      timeoutMs: 60_000,
      deliver: (_row, _deps, ctx) => {
        signal = ctx.signal;
        return new Promise<DeliveryOutcome>(() => {});
      },
    });
    insert({ kind: alertKind.kind, payload: { n: 1 } });

    void outbox.drain("alerts");
    await flush();
    const stopped = outbox.stop(10);
    expect(signal?.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(10);
    await stopped;
    expect(signal?.aborted).toBe(true);
  });

  test("no wake or drain runs after stop", async () => {
    const { outbox, insert, calls } = setup();
    outbox.handle(alertKind, { deliver: async () => delivered });
    insert({ kind: alertKind.kind, payload: { n: 1 } });
    outbox.start();
    await outbox.stop(0);
    calls.length = 0;

    outbox.wake("alerts");
    await flush();
    await outbox.drain();
    expect(calls).toEqual([]);
  });
});

describe("hooks", () => {
  test("throws from onDelivered and onDead are logged and swallowed", async () => {
    const { outbox, insert, rows, logger } = setup();
    const alertHandler: Handler<Payload> = {
      deliver: async (row) =>
        row.payload.n === 1 ? delivered : { status: "dead", error: "bad" },
      onDelivered: () => {
        throw new Error("audit down");
      },
      onDead: async () => {
        throw new Error("sentry down");
      },
    };
    outbox.handle(alertKind, alertHandler);
    const ok = insert({ kind: alertKind.kind, payload: { n: 1 } });
    insert({ kind: alertKind.kind, payload: { n: 2 } });

    const summary = await outbox.drain("alerts");

    expect(summary).toMatchObject({ delivered: 1, dead: 1 });
    expect(rows.get(ok.id)?.deliveryStatus).toBe("settled");
    expect(logger.warn).toHaveBeenCalledWith(
      "Outbox onDelivered hook failed",
      expect.objectContaining({ error_message: "audit down" }),
    );
    expect(logger.warn).toHaveBeenCalledWith(
      "Outbox onDead hook failed",
      expect.objectContaining({ error_message: "sentry down" }),
    );
  });
});

describe("settle log", () => {
  test("a claim logs one line per kind and subject with its counts", async () => {
    const { outbox, insert, logger } = setup();
    outbox.handle(alertKind, {
      deliver: async (row) => {
        if (row.payload.n === 1) return delivered;
        if (row.payload.n === 2) return { status: "skipped", reason: "muted" };
        throw new Error("boom");
      },
    });
    for (const n of [1, 2, 3]) {
      insert({ kind: alertKind.kind, subjectKey: "s:1", payload: { n } });
    }
    insert({ kind: alertKind.kind, subjectKey: "s:2", payload: { n: 1 } });

    await outbox.drain("alerts");

    expect(logger.info).toHaveBeenCalledTimes(2);
    expect(logger.info).toHaveBeenCalledWith(
      "Outbox rows settled",
      expect.objectContaining({
        lane: "alerts",
        kind: alertKind.kind,
        subject_key: "s:1",
        delivered: 1,
        skipped: 1,
        retried: 1,
        dead: 0,
        max_attempts: 1,
        skip_reasons: ["muted"],
        retry_error: expect.stringContaining("boom"),
      }),
    );
    expect(logger.info).toHaveBeenCalledWith(
      "Outbox rows settled",
      expect.objectContaining({ subject_key: "s:2", delivered: 1 }),
    );
  });

  test("an empty claim logs nothing", async () => {
    const { outbox, logger } = setup();
    outbox.handle(alertKind, { deliver: async () => delivered });

    await outbox.drain("alerts");

    expect(logger.info).not.toHaveBeenCalled();
  });
});

describe("sweepExpired", () => {
  test("dead-letters every expired row, claimed or not, and tells onDead", async () => {
    const { outbox, insert, rows, deadLetters } = setup();
    const onDead = vi.fn();
    outbox.handle(alertKind, { deliver: async () => delivered, onDead });
    const tenMinutesAgo = START / 1000 - 10 * 60;
    const neverClaimed = insert({
      kind: alertKind.kind,
      payload: { n: 1 },
      deadlineAt: tenMinutesAgo,
    });
    const abandoned = insert({
      kind: alertKind.kind,
      payload: { n: 2 },
      attempts: 2,
      deadlineAt: tenMinutesAgo,
      lastError: "timeout",
    });
    const quiet = insert({
      kind: alertKind.kind,
      payload: { n: 3 },
      attempts: 1,
      deadlineAt: tenMinutesAgo,
    });
    const unparseable = insert({
      kind: alertKind.kind,
      payload: { n: "x" },
      deadlineAt: tenMinutesAgo,
    });
    // Past its deadline but inside the grace: a claim may still be sending.
    const recent = insert({
      kind: alertKind.kind,
      payload: { n: 4 },
      deadlineAt: START / 1000 - 60,
    });

    const result = await outbox.sweepExpired();

    expect(result).toEqual({ deadLettered: 4 });
    expect([...rows.keys()]).toEqual([recent.id]);
    expect(deadLetters.map((d) => [d.row.id, d.error])).toEqual([
      [neverClaimed.id, "expired before it was claimed"],
      [abandoned.id, "timeout"],
      [quiet.id, "expired before delivery completed"],
      [unparseable.id, "expired before it was claimed"],
    ]);
    expect(onDead).toHaveBeenCalledTimes(1);
    expect(onDead.mock.calls[0]?.[0]).toEqual([
      expect.objectContaining({ payload: { n: 1 } }),
      expect.objectContaining({ payload: { n: 2 } }),
      expect.objectContaining({ payload: { n: 3 } }),
      expect.objectContaining({
        row: expect.objectContaining({ id: unparseable.id }),
        payload: null,
      }),
    ]);
  });

  test("the grace outlasts the longest lease of an attached lane", async () => {
    const { outbox, insert, rows } = setup();
    // hooks: batch 50, concurrency 10 → 5 waves × 120 s + 5 s = 605 s lease
    outbox.handle(hookKind, {
      timeoutMs: 120_000,
      deliver: async () => delivered,
    });
    const inside = insert({
      kind: hookKind.kind,
      payload: { n: 1 },
      attempts: 1,
      deadlineAt: START / 1000 - 600,
    });
    const outside = insert({
      kind: hookKind.kind,
      payload: { n: 2 },
      attempts: 1,
      deadlineAt: START / 1000 - 700,
    });

    expect(await outbox.sweepExpired()).toEqual({ deadLettered: 1 });
    expect(rows.has(inside.id)).toBe(true);
    expect(rows.has(outside.id)).toBe(false);
  });

  test("two machines sweeping the same rows report and hook each row once", async () => {
    const memory = createMemoryStore(() => Date.now());
    const make = (workerId: string) => {
      const onDead = vi.fn();
      const logger = makeLogger();
      const outbox = createOutboxEngine({
        store: memory.store,
        workerId,
        lanes: LANES,
        logger,
        now: () => Date.now(),
      });
      outbox.handle(alertKind, { deliver: async () => delivered, onDead });
      return { outbox, onDead, logger };
    };
    const a = make("a");
    const b = make("b");
    memory.insert({
      kind: alertKind.kind,
      payload: { n: 1 },
      attempts: 1,
      deadlineAt: START / 1000 - 3600,
    });

    const [first, second] = await Promise.all([
      a.outbox.sweepExpired(),
      b.outbox.sweepExpired(),
    ]);

    expect(first.deadLettered + second.deadLettered).toBe(1);
    expect(a.onDead.mock.calls.length + b.onDead.mock.calls.length).toBe(1);
    expect(
      a.logger.error.mock.calls.length + b.logger.error.mock.calls.length,
    ).toBe(1);
    expect(memory.deadLetters).toHaveLength(1);
  });

  test("loops in batches of 200 until one comes back short", async () => {
    const { outbox, insert, calls, rows } = setup();
    outbox.handle(alertKind, { deliver: async () => delivered });
    for (let i = 0; i < 450; i++) {
      insert({
        kind: alertKind.kind,
        payload: { n: i },
        deadlineAt: START / 1000 - 7200,
      });
    }

    const result = await outbox.sweepExpired();

    expect(result.deadLettered).toBe(450);
    expect(rows.size).toBe(0);
    expect(calls.filter((c) => c === "listExpired")).toHaveLength(3);
  });
});

describe("runRetention", () => {
  test("prunes each kind past its retention in batches, then dead letters", async () => {
    const prune = vi.fn<Store["prune"]>();
    prune
      .mockResolvedValueOnce(1000)
      .mockResolvedValueOnce(1000)
      .mockResolvedValueOnce(3)
      .mockResolvedValueOnce(0);
    const pruneDeadLetters = vi.fn<Store["pruneDeadLetters"]>();
    pruneDeadLetters.mockResolvedValueOnce(1000).mockResolvedValueOnce(7);
    prune.mockResolvedValueOnce(5);
    // A kind with settled rows and no handler attached any more.
    const settledKinds = vi.fn<Store["settledKinds"]>(async () => [
      "test.gone",
    ]);
    const { store } = createMemoryStore();
    const { outbox } = setup({
      store: { ...store, prune, pruneDeadLetters, settledKinds },
    });
    outbox.handle(alertKind, { deliver: async () => delivered });
    outbox.handle(kind("test.long", "hooks", 45), {
      deliver: async () => delivered,
    });

    const result = await outbox.runRetention();

    const nowSeconds = START / 1000;
    expect(prune.mock.calls.map(([args]) => args)).toEqual([
      { kind: "test.alert", cutoff: nowSeconds - 7 * 86_400, batch: 1000 },
      { kind: "test.alert", cutoff: nowSeconds - 7 * 86_400, batch: 1000 },
      { kind: "test.alert", cutoff: nowSeconds - 7 * 86_400, batch: 1000 },
      { kind: "test.long", cutoff: nowSeconds - 45 * 86_400, batch: 1000 },
      { kind: "test.gone", cutoff: nowSeconds - 45 * 86_400, batch: 1000 },
    ]);
    expect(settledKinds).toHaveBeenCalledWith({
      exclude: ["test.alert", "test.long"],
    });
    expect(pruneDeadLetters).toHaveBeenCalledWith({
      cutoff: nowSeconds - 90 * 86_400,
      batch: 1000,
    });
    expect(result).toEqual({
      pruned: { "test.alert": 2003, "test.long": 0, "test.gone": 5 },
      deadLetters: 1007,
    });
  });
});

describe("rows that change under a send", () => {
  test("a row canceled while sending is not dead-lettered when the send dies", async () => {
    const { outbox, insert, rows, deadLetters, logger } = setup();
    const onDead = vi.fn();
    const gate = deferred<DeliveryOutcome>();
    outbox.handle(alertKind, { deliver: () => gate.promise, onDead });
    const row = insert({ kind: alertKind.kind, payload: { n: 1 } });

    const drain = outbox.drain("alerts");
    await flush();
    // `cancel` from another process while the send is out.
    Object.assign(rows.get(row.id) ?? {}, {
      deliveryStatus: "settled",
      outcome: "canceled",
      lockedBy: null,
      lockedUntil: null,
    });
    gate.resolve({ status: "dead", error: "gone" });
    const summary = await drain;

    expect(summary.dead).toBe(0);
    expect(deadLetters).toEqual([]);
    expect(rows.get(row.id)?.outcome).toBe("canceled");
    expect(onDead).not.toHaveBeenCalled();
    expect(logger.error).not.toHaveBeenCalled();
  });

  test("a row canceled while sending is recorded as delivered when it was sent", async () => {
    const { outbox, insert, rows } = setup();
    const gate = deferred<DeliveryOutcome>();
    outbox.handle(alertKind, { deliver: () => gate.promise });
    const row = insert({ kind: alertKind.kind, payload: { n: 1 } });

    const drain = outbox.drain("alerts");
    await flush();
    Object.assign(rows.get(row.id) ?? {}, {
      deliveryStatus: "settled",
      outcome: "canceled",
    });
    gate.resolve(delivered);
    await drain;

    expect(rows.get(row.id)).toMatchObject({
      deliveryStatus: "settled",
      outcome: "delivered",
    });
  });

  test("a row canceled while sending stays canceled when the send fails", async () => {
    const { outbox, insert, rows } = setup();
    const gate = deferred<DeliveryOutcome>();
    outbox.handle(alertKind, {
      deliver: async () => {
        await gate.promise;
        throw new Error("down");
      },
    });
    const row = insert({ kind: alertKind.kind, payload: { n: 1 } });

    const drain = outbox.drain("alerts");
    await flush();
    Object.assign(rows.get(row.id) ?? {}, {
      deliveryStatus: "settled",
      outcome: "canceled",
    });
    gate.resolve(delivered);
    await drain;

    expect(rows.get(row.id)).toMatchObject({
      outcome: "canceled",
      lastError: null,
    });
  });
});

describe("batch retries", () => {
  test("every row a batch call leaves behind comes back in one claim", async () => {
    const { outbox, insert, rows } = setup({ random: () => 0.7 });
    const a = insert({ kind: hookKind.kind, payload: { n: 1 }, attempts: 0 });
    const b = insert({ kind: hookKind.kind, payload: { n: 2 }, attempts: 3 });
    const c = insert({ kind: hookKind.kind, payload: { n: 3 }, attempts: 1 });
    const d = insert({ kind: hookKind.kind, payload: { n: 4 }, attempts: 2 });
    const calls: number[][] = [];
    let round = 0;
    outbox.handle(hookKind, {
      deliverBatch: async (batch) => {
        calls.push(batch.map((row) => row.id));
        round++;
        if (round === 1) throw new Error("provider 500");
        if (round === 2) {
          // d delivered, the rest missing from the map
          return new Map<number, DeliveryOutcome>([[d.id, delivered]]);
        }
        return new Map(batch.map((row) => [row.id, delivered]));
      },
    });

    const first = await outbox.drain("hooks");
    expect(first.retried).toBe(4);
    const due = new Set(
      [a, b, c, d].map((row) => rows.get(row.id)?.nextAttemptAt),
    );
    // One delay, from the highest attempts (b: 4 after the claim): ceiling
    // 16 s, 8 s + 0.7 × 8 s = 13.6 s → 14 s.
    expect([...due]).toEqual([START / 1000 + 14]);

    await vi.advanceTimersByTimeAsync(14_000);
    const second = await outbox.drain("hooks");
    expect(second).toMatchObject({ claimed: 4, delivered: 1, retried: 3 });
    expect(
      new Set([a, b, c].map((row) => rows.get(row.id)?.nextAttemptAt)).size,
    ).toBe(1);

    await vi.advanceTimersByTimeAsync(30_000);
    await outbox.drain("hooks");
    // The same rows each time, so a key derived from the ids is stable.
    expect(calls[1]).toEqual(calls[0]);
    expect(calls[2]).toEqual([a.id, b.id, c.id]);
  });

  test("a row the shared delay would carry past its deadline is dead", async () => {
    const { outbox, insert, rows, deadLetters } = setup();
    const soon = insert({
      kind: hookKind.kind,
      payload: { n: 1 },
      attempts: 5,
      deadlineAt: START / 1000 + 10,
    });
    const later = insert({ kind: hookKind.kind, payload: { n: 2 } });
    outbox.handle(hookKind, {
      deliverBatch: async () => {
        throw new Error("down");
      },
    });

    const summary = await outbox.drain("hooks");

    expect(summary).toMatchObject({ retried: 1, dead: 1 });
    expect(deadLetters.map((entry) => entry.row.id)).toEqual([soon.id]);
    expect(rows.get(later.id)?.deliveryStatus).toBe("pending");
  });
});

describe("bounded calls", () => {
  test("load gets a signal and is bounded by the timeout", async () => {
    const { outbox, insert, rows } = setup();
    let signal: AbortSignal | undefined;
    const deliver = vi.fn(async () => delivered);
    outbox.handle(alertKind, {
      timeoutMs: 100,
      load: (_rows, ctx) => {
        signal = ctx.signal;
        return new Promise<undefined>(() => {});
      },
      deliver,
    });
    const row = insert({ kind: alertKind.kind, payload: { n: 1 } });

    const drain = outbox.drain("alerts");
    await vi.advanceTimersByTimeAsync(100);
    const summary = await drain;

    expect(signal?.aborted).toBe(true);
    expect(deliver).not.toHaveBeenCalled();
    expect(summary.retried).toBe(1);
    expect(rows.get(row.id)?.lastError).toMatch(/timed out/);
  });

  test("a hung hook is abandoned after the handler's timeout", async () => {
    const { outbox, insert, logger } = setup();
    outbox.handle(alertKind, {
      timeoutMs: 100,
      deliver: async () => delivered,
      onDelivered: () => new Promise<void>(() => {}),
    });
    insert({ kind: alertKind.kind, payload: { n: 1 } });

    const drain = outbox.drain("alerts");
    await vi.advanceTimersByTimeAsync(100);
    const summary = await drain;

    expect(summary.delivered).toBe(1);
    expect(logger.warn).toHaveBeenCalledWith(
      "Outbox onDelivered hook failed",
      expect.objectContaining({ error_message: "timed out after 100ms" }),
    );
  });

  test("a throwing settleStatements retries its kind and commits the rest", async () => {
    const { outbox, insert, rows, logger } = setup();
    const otherKind = kind("test.other", "alerts");
    outbox.handle(alertKind, {
      deliver: async () => delivered,
      settleStatements: () => {
        throw new Error("bad statement");
      },
    });
    outbox.handle(otherKind, {
      deliver: async () => ({ status: "skipped", reason: "nope" }),
    });
    const failing = insert({ kind: alertKind.kind, payload: { n: 1 } });
    const fine = insert({ kind: otherKind.kind, payload: { n: 2 } });

    const summary = await outbox.drain("alerts");

    expect(summary).toMatchObject({ delivered: 0, skipped: 1, retried: 1 });
    expect(rows.get(fine.id)?.outcome).toBe("skipped");
    expect(rows.get(failing.id)).toMatchObject({
      deliveryStatus: "pending",
      lockedBy: null,
      lastError: "settleStatements failed: bad statement",
    });
    expect(logger.error).toHaveBeenCalledWith(
      "Outbox settleStatements failed",
      expect.objectContaining({ error_message: "bad statement" }),
    );
  });
});

describe("loops", () => {
  test("start drains a lane that is only woken in process", async () => {
    const { outbox, insert, rows } = setup();
    outbox.handle(hookKind, { deliver: async () => delivered });
    // Left from before a restart: nothing will wake `hooks` for it.
    const row = insert({ kind: hookKind.kind, payload: { n: 1 } });

    outbox.start();
    await flush();

    expect(rows.get(row.id)?.deliveryStatus).toBe("settled");
    await outbox.stop(0);
  });

  test("drain joins the lane's running loop instead of starting another", async () => {
    const { outbox, insert, calls } = setup();
    const gate = deferred<DeliveryOutcome>();
    let active = 0;
    let peak = 0;
    outbox.handle(alertKind, {
      timeoutMs: 60_000,
      deliver: async () => {
        active++;
        peak = Math.max(peak, active);
        await gate.promise;
        active--;
        return delivered;
      },
    });
    // alerts: concurrency 5
    for (let n = 0; n < 5; n++) {
      insert({ kind: alertKind.kind, payload: { n } });
    }

    outbox.start();
    await flush();
    for (let n = 5; n < 10; n++) {
      insert({ kind: alertKind.kind, payload: { n } });
    }
    let done = false;
    const drain = outbox.drain("alerts").then((summary) => {
      done = true;
      return summary;
    });
    await flush();

    // No second claim beside the running one, so never more than 5 sends.
    expect(calls.filter((c) => c === "claim")).toHaveLength(1);
    expect(peak).toBe(5);
    expect(done).toBe(false);

    gate.resolve(delivered);
    const summary = await drain;
    expect(peak).toBe(5);
    expect(summary.delivered).toBe(10);
    await outbox.stop(0);
  });

  test("an expired older row stops blocking its ordering key one lease after its deadline", async () => {
    const { outbox, insert, rows } = setup();
    outbox.handle(alertKind, { deliver: async () => delivered });
    // alerts lease: ceil(20 / 5) × 10 s + 5 s = 45 s
    insert({
      kind: alertKind.kind,
      payload: { n: 1 },
      orderingKey: "ch",
      deadlineAt: START / 1000 - 30,
    });
    const next = insert({
      kind: alertKind.kind,
      payload: { n: 2 },
      orderingKey: "ch",
    });

    expect((await outbox.drain("alerts")).claimed).toBe(0);

    await vi.advanceTimersByTimeAsync(15_000);
    expect((await outbox.drain("alerts")).delivered).toBe(1);
    expect(rows.get(next.id)?.outcome).toBe("delivered");
  });
});
