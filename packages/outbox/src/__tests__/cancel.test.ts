import { db, eq } from "@openstatus/db";
import { outboxSummary } from "@openstatus/db/src/schema";
import { afterAll, describe, expect, test } from "vitest";

import { cancel } from "../cancel";
import { countBySubject } from "../count";
import type { OutboxDb } from "../db-types";
import { chunk, forget, forgetMany } from "../forget";
import { createStore } from "../store";
import { getRow, insertRow, testRun } from "./fixtures";

const run = testRun("cancel");
afterAll(() => run.cleanup());

const store = createStore(db);
const kind = run.kind();

describe("cancel", () => {
  test("settles the subject's pending rows as canceled, nothing else", async () => {
    const subjectKey = run.subject("one");
    const pending = await insertRow({ kind, subjectKey });
    const leased = await insertRow({ kind, subjectKey });
    await store.claim({
      workerId: "worker-a",
      kinds: [kind],
      limit: 1,
      leaseSeconds: 30,
    });
    const delivered = await insertRow({
      kind,
      subjectKey,
      deliveryStatus: "settled",
      outcome: "delivered",
      settledAt: 1_000,
    });
    const elsewhere = await insertRow({ kind, subjectKey: run.subject("two") });

    const count = await db.transaction((tx) => cancel(tx, { subjectKey }));
    expect(count).toBe(2);

    for (const id of [pending.id, leased.id]) {
      const row = await getRow(id);
      expect(row).toMatchObject({
        deliveryStatus: "settled",
        outcome: "canceled",
        lockedBy: null,
        lockedUntil: null,
      });
      expect(row?.settledAt).not.toBeNull();
    }
    expect((await getRow(delivered.id))?.outcome).toBe("delivered");
    expect((await getRow(elsewhere.id))?.deliveryStatus).toBe("pending");

    // a canceled row is never claimed
    expect(
      await store.claim({
        workerId: "worker-a",
        kinds: [kind],
        limit: 10,
        leaseSeconds: 30,
      }),
    ).toHaveLength(1);
  });

  test("keeps the subject's summary and dead letters", async () => {
    const subjectKey = run.subject("summary");
    await insertRow({
      kind,
      subjectKey,
      deliveryStatus: "settled",
      outcome: "delivered",
      settledAt: 1_000,
    });
    await store.prune({ kind, cutoff: 2_000, batch: 10 });
    const dying = await insertRow({ kind, subjectKey });
    await store.deadLetter([{ row: dying, error: "boom" }]);

    expect(await cancel(db, { subjectKey })).toBe(0);
    expect(await countBySubject(db, { subjectKey })).toMatchObject({
      delivered: 1,
      failed: 1,
    });
  });
});

describe("forget", () => {
  test("removes every trace of the subject, and nothing else", async () => {
    const subjectKey = run.subject("gone");
    const kept = run.subject("kept");
    await insertRow({
      kind,
      subjectKey,
      deliveryStatus: "settled",
      outcome: "delivered",
      settledAt: 1_000,
    });
    await store.prune({ kind, cutoff: 2_000, batch: 10 });
    const pending = await insertRow({ kind, subjectKey });
    const settled = await insertRow({
      kind,
      subjectKey,
      deliveryStatus: "settled",
      outcome: "skipped",
      settledAt: 1_000,
    });
    const dying = await insertRow({ kind, subjectKey });
    await store.deadLetter([{ row: dying, error: "boom" }]);
    const other = await insertRow({ kind, subjectKey: kept });

    await db.transaction((tx) => forget(tx, { subjectKey }));

    expect(await getRow(pending.id)).toBeUndefined();
    expect(await getRow(settled.id)).toBeUndefined();
    expect(await countBySubject(db, { subjectKey })).toEqual({
      delivered: 0,
      skipped: 0,
      canceled: 0,
      pending: 0,
      failed: 0,
    });
    const summary = await db
      .select()
      .from(outboxSummary)
      .where(eq(outboxSummary.subjectKey, subjectKey))
      .all();
    expect(summary).toEqual([]);
    expect((await getRow(other.id))?.deliveryStatus).toBe("pending");
  });

  test("rolls back with the transaction it is given", async () => {
    const subjectKey = run.subject("rollback");
    const row = await insertRow({ kind, subjectKey });
    await expect(
      db.transaction(async (tx) => {
        await forget(tx, { subjectKey });
        throw new Error("rollback");
      }),
    ).rejects.toThrow("rollback");
    expect(await getRow(row.id)).toBeDefined();
  });
});

/** `db`, counting the DELETE statements built on it. */
function countingDb() {
  const counter = { deletes: 0 };
  const handle = new Proxy(db, {
    get(target, prop, receiver) {
      if (prop === "delete") {
        return (...args: Parameters<OutboxDb["delete"]>) => {
          counter.deletes += 1;
          return target.delete(...args);
        };
      }
      return Reflect.get(target, prop, receiver);
    },
  });
  return { handle, counter };
}

describe("forgetMany", () => {
  test("chunks keys in order, none for an empty list", () => {
    expect(chunk([], 500)).toEqual([]);
    expect(chunk([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
    expect(
      chunk(Array.from({ length: 1200 }), 500).map((part) => part.length),
    ).toEqual([500, 500, 200]);
  });

  test("1,200 subjects cost three statements per 500 keys", async () => {
    const subjectKeys = Array.from({ length: 1200 }, (_, i) =>
      run.subject(`many-${i}`),
    );
    const first = await insertRow({ kind, subjectKey: subjectKeys[0] ?? "" });
    const last = await insertRow({
      kind,
      subjectKey: subjectKeys[1199] ?? "",
    });
    const kept = await insertRow({ kind, subjectKey: run.subject("kept") });

    const { handle, counter } = countingDb();
    await forgetMany(handle, { subjectKeys });

    expect(counter.deletes).toBe(9);
    expect(await getRow(first.id)).toBeUndefined();
    expect(await getRow(last.id)).toBeUndefined();
    expect(await getRow(kept.id)).toBeDefined();
  });

  test("an empty list issues nothing", async () => {
    const { handle, counter } = countingDb();
    await forgetMany(handle, { subjectKeys: [] });
    expect(counter.deletes).toBe(0);
  });
});
