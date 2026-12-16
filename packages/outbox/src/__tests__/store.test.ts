import { db, eq, inArray, sql } from "@openstatus/db";
import {
  outbox,
  outboxDeadLetter,
  outboxSummary,
} from "@openstatus/db/src/schema";
import { createTestWorkspace } from "@openstatus/db/src/test/factories";
import { afterAll, afterEach, describe, expect, test } from "vitest";

import { cancel } from "../cancel";
import { createStore } from "../store";
import { getRow, insertRow, now, testRun } from "./fixtures";

const run = testRun("store");
const store = createStore(db);
const kind = run.kind("a");
const otherKind = run.kind("b");
const subjectKey = run.subject();

afterEach(() => run.cleanup());
afterAll(() => run.cleanup());

const claim = (workerId: string, kinds = [kind]) =>
  store.claim({ workerId, kinds, limit: 20, leaseSeconds: 30 });

const due = (kinds: string[], leaseSeconds = 30) =>
  store.hasDue({ kinds, leaseSeconds });

const ids = (rows: { id: number }[]) => rows.map((row) => row.id).sort();

describe("claim", () => {
  test("claims only the oldest pending row per ordering key", async () => {
    const first = await insertRow({
      kind,
      subjectKey,
      orderingKey: run.key("k1"),
    });
    await insertRow({ kind, subjectKey, orderingKey: run.key("k1") });
    const other = await insertRow({
      kind,
      subjectKey,
      orderingKey: run.key("k2"),
    });

    const claimed = await claim("worker-a");
    expect(ids(claimed)).toEqual(ids([first, other]));
    expect(claimed.every((row) => row.attempts === 1)).toBe(true);
    expect(claimed.every((row) => row.lockedBy === "worker-a")).toBe(true);
    expect(claimed.every((row) => row.payload !== null)).toBe(true);

    // leased rows are not claimable by another worker, and still block
    expect(await claim("worker-b")).toEqual([]);
  });

  test("a store scoped to a workspace sees only that workspace's rows", async () => {
    const { workspace: mine } = await createTestWorkspace();
    const { workspace: other } = await createTestWorkspace();
    const row = { kind, subjectKey, deadlineAt: now() + 60 };
    await insertRow({ ...row, workspaceId: other.id });
    await insertRow({ ...row, workspaceId: null });

    const scoped = createStore(db, { workspaceIds: [mine.id] });
    const args = { kinds: [kind], leaseSeconds: 30 };
    const claimScoped = () =>
      scoped.claim({ ...args, workerId: "worker-a", limit: 20 });
    const expiring = () =>
      scoped.listExpired({ before: now() + 120, limit: 1000 });

    expect(await scoped.hasDue(args)).toBe(false);
    expect(await claimScoped()).toEqual([]);
    expect(await expiring()).toEqual([]);

    const own = await insertRow({ ...row, workspaceId: mine.id });
    expect(await scoped.hasDue(args)).toBe(true);
    expect(ids(await expiring())).toEqual([own.id]);
    expect(ids(await claimScoped())).toEqual([own.id]);
  });

  test("an older row of another kind blocks the same ordering key", async () => {
    await insertRow({
      kind: otherKind,
      subjectKey,
      orderingKey: run.key("shared"),
    });
    await insertRow({ kind, subjectKey, orderingKey: run.key("shared") });
    expect(await claim("worker-a")).toEqual([]);
  });

  test("a settled older row no longer blocks", async () => {
    const older = await insertRow({ kind, subjectKey, orderingKey: run.key() });
    const newer = await insertRow({ kind, subjectKey, orderingKey: run.key() });
    await store.settleDelivered([older.id]);
    expect(ids(await claim("worker-a"))).toEqual([newer.id]);
  });

  test("rows with a null ordering key are never blocked", async () => {
    const a = await insertRow({ kind, subjectKey, orderingKey: null });
    const b = await insertRow({ kind, subjectKey, orderingKey: null });
    expect(ids(await claim("worker-a"))).toEqual(ids([a, b]));
  });

  test("claims only the kinds asked for", async () => {
    const mine = await insertRow({ kind, subjectKey });
    const theirs = await insertRow({ kind: otherKind, subjectKey });
    expect(ids(await claim("worker-a"))).toEqual([mine.id]);
    expect(ids(await claim("worker-a", [otherKind]))).toEqual([theirs.id]);
  });

  test("no kinds claims nothing", async () => {
    const row = await insertRow({ kind, subjectKey });
    expect(await claim("worker-a", [])).toEqual([]);
    expect((await getRow(row.id))?.attempts).toBe(0);
  });

  test("skips rows not yet due or past their deadline", async () => {
    await insertRow({ kind, subjectKey, nextAttemptAt: now() + 600 });
    await insertRow({ kind, subjectKey, deadlineAt: now() - 1 });
    expect(await claim("worker-a")).toEqual([]);
  });

  test("the lease never runs past the deadline", async () => {
    const deadlineAt = now() + 5;
    await insertRow({ kind, subjectKey, deadlineAt });
    const [row] = await claim("worker-a");
    expect(row?.lockedUntil).toBe(deadlineAt);
  });

  test("an older row one lease past its deadline no longer blocks its key", async () => {
    const orderingKey = run.key("expired");
    // Past its deadline by 20 s: a claim with a 30 s lease may still be
    // sending it, so it blocks; with a 10 s lease it cannot be.
    await insertRow({
      kind,
      subjectKey,
      orderingKey,
      deadlineAt: now() - 20,
    });
    const next = await insertRow({ kind, subjectKey, orderingKey });

    expect(await claim("worker-a")).toEqual([]);
    const claimed = await store.claim({
      workerId: "worker-a",
      kinds: [kind],
      limit: 20,
      leaseSeconds: 10,
    });
    expect(ids(claimed)).toEqual([next.id]);
  });

  test("an expired lease is claimable again", async () => {
    const row = await insertRow({ kind, subjectKey });
    await db
      .update(outbox)
      .set({ lockedBy: "gone", lockedUntil: now() - 1 })
      .where(eq(outbox.id, row.id));
    const [claimed] = await claim("worker-a");
    expect(claimed?.lockedBy).toBe("worker-a");
  });
});

describe("hasDue", () => {
  test("finds a due row of the kinds asked for, and writes nothing", async () => {
    expect(await due([kind])).toBe(false);
    const row = await insertRow({ kind, subjectKey });
    await insertRow({
      kind: otherKind,
      subjectKey,
      nextAttemptAt: now() + 600,
    });

    expect(await due([kind])).toBe(true);
    expect(await due([otherKind])).toBe(false);
    expect(await due([])).toBe(false);
    expect(await getRow(row.id)).toEqual(row);
  });

  test("an expired or leased row is not due", async () => {
    await insertRow({ kind, subjectKey, deadlineAt: now() - 1 });
    expect(await due([kind])).toBe(false);

    const leased = await insertRow({ kind, subjectKey });
    await db
      .update(outbox)
      .set({ lockedBy: "peer", lockedUntil: now() + 60 })
      .where(eq(outbox.id, leased.id));
    expect(await due([kind])).toBe(false);

    await db
      .update(outbox)
      .set({ lockedUntil: now() - 1 })
      .where(eq(outbox.id, leased.id));
    expect(await due([kind])).toBe(true);
  });

  test("a due row behind an older pending row of its key is not due", async () => {
    const orderingKey = run.key("probe");
    // Not due itself, but pending: it holds the key for the row behind it.
    const older = await insertRow({
      kind,
      subjectKey,
      orderingKey,
      nextAttemptAt: now() + 600,
    });
    await insertRow({ kind, subjectKey, orderingKey });
    expect(await due([kind])).toBe(false);

    // The same rule as the claim: one lease past its deadline, it stops blocking.
    await db
      .update(outbox)
      .set({ deadlineAt: now() - 20 })
      .where(eq(outbox.id, older.id));
    expect(await due([kind])).toBe(false);
    expect(await due([kind], 10)).toBe(true);
  });
});

describe("settling", () => {
  test("a delivered row is settled with its extra statements in the batch", async () => {
    const row = await insertRow({ kind, subjectKey });
    const witness = await insertRow({ kind: otherKind, subjectKey });
    await claim("worker-a");

    await store.settleDelivered(
      [row.id],
      [
        db
          .update(outbox)
          .set({ lastError: "extra" })
          .where(eq(outbox.id, witness.id)),
      ],
    );

    const stored = await getRow(row.id);
    expect(stored?.deliveryStatus).toBe("settled");
    expect(stored?.outcome).toBe("delivered");
    expect(stored?.settledAt).toBeGreaterThanOrEqual(now() - 5);
    expect(stored?.lockedBy).toBeNull();
    expect(stored?.lockedUntil).toBeNull();
    expect((await getRow(witness.id))?.lastError).toBe("extra");
  });

  test("a failing extra statement rolls the settle back", async () => {
    const row = await insertRow({ kind, subjectKey });
    const taken = await insertRow({ kind, subjectKey });
    await expect(
      store.settleDelivered(
        [row.id],
        [
          db
            .update(outbox)
            .set({ dedupKey: taken.dedupKey })
            .where(eq(outbox.id, row.id)),
        ],
      ),
    ).rejects.toThrow();
    expect((await getRow(row.id))?.deliveryStatus).toBe("pending");
  });

  test("a skipped row keeps its reason and gets a settled_at", async () => {
    const row = await insertRow({ kind, subjectKey });
    await claim("worker-a");
    await store.settleSkipped(
      [{ id: row.id, reason: "y".repeat(3000) }],
      "worker-a",
    );
    const stored = await getRow(row.id);
    expect(stored?.outcome).toBe("skipped");
    expect(stored?.settledAt).not.toBeNull();
    expect(stored?.lastError).toHaveLength(2000);
  });

  test("a rescheduled row waits for its next attempt", async () => {
    const row = await insertRow({ kind, subjectKey });
    await claim("worker-a");
    const before = now();
    await store.reschedule(
      [{ id: row.id, error: "x".repeat(3000), delaySeconds: 600 }],
      "worker-a",
    );
    expect(await claim("worker-a")).toEqual([]);

    const stored = await getRow(row.id);
    // On the database clock.
    expect(stored?.nextAttemptAt).toBeGreaterThanOrEqual(before + 600 - 5);
    expect(stored?.nextAttemptAt).toBeLessThanOrEqual(now() + 600 + 5);
    expect(stored?.lockedBy).toBeNull();
    expect(stored?.lastError).toHaveLength(2000);
    expect(stored?.attempts).toBe(1);
  });

  test("a worker that lost its lease cannot reschedule, release or skip the row", async () => {
    const row = await insertRow({ kind, subjectKey });
    await claim("worker-a");
    // worker-a's lease lapsed and a peer took the row
    await db
      .update(outbox)
      .set({ lockedUntil: now() - 1 })
      .where(eq(outbox.id, row.id));
    expect(ids(await claim("worker-b"))).toEqual([row.id]);

    await store.reschedule(
      [{ id: row.id, error: "late", delaySeconds: 600 }],
      "worker-a",
    );
    await store.release([row.id], "worker-a");
    await store.settleSkipped([{ id: row.id, reason: "late" }], "worker-a");

    const stored = await getRow(row.id);
    expect(stored).toMatchObject({
      deliveryStatus: "pending",
      lockedBy: "worker-b",
      lastError: null,
    });
    expect(stored?.lockedUntil).toBeGreaterThan(now());
  });

  test("release hands rows back", async () => {
    const row = await insertRow({ kind, subjectKey });
    await claim("worker-a");
    await store.release([row.id], "worker-a");
    expect(ids(await claim("worker-b"))).toEqual([row.id]);
  });

  test("shutdown release keeps the leases of rows still sending", async () => {
    const sending = await insertRow({ kind, subjectKey });
    const idle = await insertRow({ kind, subjectKey });
    await claim("worker-a");

    await store.releaseWorker({
      workerId: "worker-a",
      exceptIds: [sending.id],
    });
    expect((await getRow(sending.id))?.lockedBy).toBe("worker-a");
    expect((await getRow(idle.id))?.lockedBy).toBeNull();

    await store.releaseWorker({ workerId: "worker-a", exceptIds: [] });
    expect((await getRow(sending.id))?.lockedBy).toBeNull();
  });

  test("shutdown release touches pending rows only", async () => {
    const settled = await insertRow({
      kind,
      subjectKey,
      deliveryStatus: "settled",
      outcome: "delivered",
      settledAt: now(),
    });
    await db
      .update(outbox)
      .set({ lockedBy: "worker-a", lockedUntil: now() + 60 })
      .where(eq(outbox.id, settled.id));
    await store.releaseWorker({ workerId: "worker-a", exceptIds: [] });
    expect((await getRow(settled.id))?.lockedBy).toBe("worker-a");
  });

  test("a row canceled meanwhile: delivered is recorded, skip and retry are not", async () => {
    const sent = await insertRow({ kind, subjectKey });
    const skipped = await insertRow({ kind, subjectKey });
    const retried = await insertRow({ kind, subjectKey });
    await claim("worker-a");
    await cancel(db, { subjectKey });

    await store.settleDelivered([sent.id]);
    await store.settleSkipped([{ id: skipped.id, reason: "nope" }], "worker-a");
    await store.reschedule(
      [{ id: retried.id, error: "down", delaySeconds: 5 }],
      "worker-a",
    );

    expect(await getRow(sent.id)).toMatchObject({
      deliveryStatus: "settled",
      outcome: "delivered",
    });
    for (const id of [skipped.id, retried.id]) {
      expect(await getRow(id)).toMatchObject({
        deliveryStatus: "settled",
        outcome: "canceled",
        lastError: null,
      });
    }
  });

  test("a skipped or delivered row is not settled again", async () => {
    const row = await insertRow({ kind, subjectKey });
    await claim("worker-a");
    await store.settleSkipped([{ id: row.id, reason: "first" }], "worker-a");
    await store.settleDelivered([row.id]);
    await store.reschedule(
      [{ id: row.id, error: "x", delaySeconds: 5 }],
      "worker-a",
    );
    expect(await getRow(row.id)).toMatchObject({
      outcome: "skipped",
      lastError: "first",
    });
  });
});

describe("dead letters and expiry", () => {
  test("a dead letter moves the row out of the outbox", async () => {
    const inserted = await insertRow({
      kind,
      subjectKey,
      orderingKey: run.key(),
    });
    const [row] = await claim("worker-a");
    if (!row) throw new Error("nothing claimed");
    expect(await store.deadLetter([{ row, error: "z".repeat(3000) }])).toEqual([
      inserted.id,
    ]);
    // a second machine dead-lettering the same row moves nothing
    expect(await store.deadLetter([{ row, error: "again" }])).toEqual([]);

    expect(await getRow(inserted.id)).toBeUndefined();
    const dead = await db
      .select()
      .from(outboxDeadLetter)
      .where(eq(outboxDeadLetter.outboxId, inserted.id))
      .all();
    expect(dead).toHaveLength(1);
    expect(dead[0]).toMatchObject({
      kind,
      dedupKey: inserted.dedupKey,
      orderingKey: run.key(),
      subjectKey,
      payload: { n: 1 },
      attempts: 1,
    });
    expect(dead[0]?.finalError).toHaveLength(2000);
  });

  test("a canceled row is not moved", async () => {
    const row = await insertRow({ kind, subjectKey });
    await claim("worker-a");
    await cancel(db, { subjectKey });

    expect(await store.deadLetter([{ row, error: "late" }])).toEqual([]);
    expect((await getRow(row.id))?.outcome).toBe("canceled");
    const dead = await db
      .select()
      .from(outboxDeadLetter)
      .where(eq(outboxDeadLetter.outboxId, row.id))
      .all();
    expect(dead).toEqual([]);
  });

  test("a dedup key enqueued again after its row died can die again", async () => {
    const first = await insertRow({ kind, subjectKey });
    expect(await store.deadLetter([{ row: first, error: "one" }])).toEqual([
      first.id,
    ]);
    const second = await insertRow({ kind, subjectKey });
    await db
      .update(outbox)
      .set({ dedupKey: first.dedupKey })
      .where(eq(outbox.id, second.id));
    expect(await store.deadLetter([{ row: second, error: "two" }])).toEqual([
      second.id,
    ]);

    const dead = await db
      .select()
      .from(outboxDeadLetter)
      .where(eq(outboxDeadLetter.dedupKey, first.dedupKey))
      .all();
    expect(dead.map((entry) => entry.finalError).sort()).toEqual([
      "one",
      "two",
    ]);
  });

  test("the copy carries each row's own error and the row as stored", async () => {
    const a = await insertRow({ kind, subjectKey });
    const b = await insertRow({ kind, subjectKey });
    await claim("worker-a");
    const moved = await store.deadLetter([
      { row: a, error: "error a" },
      { row: b, error: "error b" },
    ]);
    expect(moved.sort()).toEqual(ids([a, b]));
    const dead = await db
      .select()
      .from(outboxDeadLetter)
      .where(inArray(outboxDeadLetter.outboxId, [a.id, b.id]))
      .all();
    expect(
      dead
        .map((entry) => [entry.outboxId, entry.finalError, entry.attempts])
        .sort(),
    ).toEqual([
      [a.id, "error a", 1],
      [b.id, "error b", 1],
    ]);
  });

  test("lists pending rows whose deadline passed before the cutoff", async () => {
    const expired = await insertRow({
      kind,
      subjectKey,
      deadlineAt: now() - 7200,
    });
    await insertRow({ kind, subjectKey, deadlineAt: now() + 300 });

    const rows = await store.listExpired({ before: now() - 3600, limit: 200 });
    const ours = rows.filter((row) => row.kind === kind);
    expect(ours.map((row) => row.id)).toEqual([expired.id]);
  });
});

describe("settledKinds", () => {
  test("lists kinds with settled rows, minus the ones excluded", async () => {
    await insertRow({
      kind,
      subjectKey,
      deliveryStatus: "settled",
      outcome: "delivered",
      settledAt: now(),
    });
    await insertRow({ kind: otherKind, subjectKey });
    const third = run.kind("c");
    await insertRow({
      kind: third,
      subjectKey,
      deliveryStatus: "settled",
      outcome: "skipped",
      settledAt: now(),
    });

    const all = await store.settledKinds({ exclude: [] });
    expect(all).toEqual(expect.arrayContaining([kind, third]));
    expect(all).not.toContain(otherKind);
    const rest = await store.settledKinds({ exclude: [kind] });
    expect(rest).toContain(third);
    expect(rest).not.toContain(kind);
  });
});

describe("prune", () => {
  const summaryOf = (key: string) =>
    db
      .select()
      .from(outboxSummary)
      .where(eq(outboxSummary.subjectKey, key))
      .all();

  test("rolls settled rows past the cutoff into the summary and deletes them", async () => {
    const old = 1_000;
    const rows = await Promise.all([
      insertRow({
        kind,
        subjectKey,
        deliveryStatus: "settled",
        outcome: "delivered",
        settledAt: old,
      }),
      insertRow({
        kind,
        subjectKey,
        deliveryStatus: "settled",
        outcome: "delivered",
        settledAt: old,
      }),
      insertRow({
        kind,
        subjectKey,
        deliveryStatus: "settled",
        outcome: "skipped",
        settledAt: old,
      }),
      insertRow({
        kind,
        subjectKey,
        deliveryStatus: "settled",
        outcome: "canceled",
        settledAt: old,
      }),
    ]);
    const recent = await insertRow({
      kind,
      subjectKey,
      deliveryStatus: "settled",
      outcome: "delivered",
      settledAt: now(),
    });
    // Pending rows are never pruned, however old.
    const pending = await insertRow({
      kind,
      subjectKey,
      createdAt: 1,
      nextAttemptAt: 1,
      deadlineAt: 2,
    });
    const otherKindRow = await insertRow({
      kind: otherKind,
      subjectKey,
      deliveryStatus: "settled",
      outcome: "delivered",
      settledAt: old,
    });

    expect(await store.prune({ kind, cutoff: now() - 60, batch: 3 })).toBe(3);
    expect(await store.prune({ kind, cutoff: now() - 60, batch: 3 })).toBe(1);
    expect(await store.prune({ kind, cutoff: now() - 60, batch: 3 })).toBe(0);

    const left = await db
      .select({ id: outbox.id })
      .from(outbox)
      .where(
        inArray(
          outbox.id,
          [...rows, recent, pending, otherKindRow].map((r) => r.id),
        ),
      )
      .all();
    expect(ids(left)).toEqual(ids([recent, pending, otherKindRow]));

    expect(await summaryOf(subjectKey)).toEqual([
      expect.objectContaining({
        kind,
        delivered: 2,
        skipped: 1,
        canceled: 1,
        failed: 0,
      }),
    ]);
  });

  test("two machines pruning at once count each row once", async () => {
    await Promise.all(
      Array.from({ length: 10 }, () =>
        insertRow({
          kind,
          subjectKey,
          deliveryStatus: "settled",
          outcome: "delivered",
          settledAt: 1_000,
        }),
      ),
    );
    const prune = () => store.prune({ kind, cutoff: now(), batch: 10 });
    const deleted = await Promise.all([prune(), prune(), prune()]);
    const rest = await prune();
    expect(deleted.reduce((a, b) => a + b, 0) + rest).toBe(10);
    expect((await summaryOf(subjectKey))[0]?.delivered).toBe(10);
  });

  test("dead letters past the cutoff roll into failed", async () => {
    const t = now();
    const [a, b] = await Promise.all([
      insertRow({ kind, subjectKey }),
      insertRow({ kind, subjectKey }),
    ]);
    if (!a || !b) throw new Error("insert failed");
    await store.deadLetter([
      { row: a, error: "boom" },
      { row: b, error: "boom" },
    ]);
    await db
      .update(outboxDeadLetter)
      .set({ diedAt: 1_000 })
      .where(eq(outboxDeadLetter.outboxId, a.id));

    // No count asserted: retention is global, and another suite's run may
    // have taken this dead letter first.
    await store.pruneDeadLetters({ cutoff: t - 60, batch: 1000 });
    const left = await db
      .select({ outboxId: outboxDeadLetter.outboxId })
      .from(outboxDeadLetter)
      .where(eq(outboxDeadLetter.subjectKey, subjectKey))
      .all();
    expect(left).toEqual([{ outboxId: b.id }]);
    expect(await summaryOf(subjectKey)).toEqual([
      expect.objectContaining({ kind, failed: 1, delivered: 0 }),
    ]);
  });
});

describe("row ids", () => {
  // A dead letter is identified by the id of the row it came from, so that id
  // must never be handed out twice. Without AUTOINCREMENT SQLite reuses the id
  // of a deleted newest row.
  test("every outbox table has an AUTOINCREMENT id", async () => {
    const table = await db.get<{ sql: string }>(
      sql`SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'outbox'`,
    );
    expect(table?.sql).toMatch(/`id` integer PRIMARY KEY AUTOINCREMENT/i);
    // retention deletes dead letters by their own id
    const dead = await db.get<{ sql: string }>(
      sql`SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'outbox_dead_letter'`,
    );
    expect(dead?.sql).toMatch(/`id` integer PRIMARY KEY AUTOINCREMENT/i);
    const summary = await db.get<{ sql: string }>(
      sql`SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'outbox_summary'`,
    );
    expect(summary?.sql).toMatch(/`id` integer PRIMARY KEY AUTOINCREMENT/i);
  });

  test("a deleted row's id is not given to the next row", async () => {
    const first = await insertRow({ kind, subjectKey });
    await db.delete(outbox).where(eq(outbox.id, first.id));
    const next = await insertRow({ kind, subjectKey });
    expect(next.id).toBeGreaterThan(first.id);
  });
});
