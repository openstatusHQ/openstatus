import { db, eq } from "@openstatus/db";
import { outboxDeadLetter } from "@openstatus/db/src/schema";
import { afterAll, describe, expect, test } from "vitest";

import { countBySubject } from "../count";
import { createStore } from "../store";
import { insertRow, now, testRun } from "./fixtures";

const run = testRun("count");
afterAll(() => run.cleanup());

const store = createStore(db);

describe("countBySubject", () => {
  test("an unknown subject counts zero", async () => {
    expect(
      await countBySubject(db, { subjectKey: run.subject("none") }),
    ).toEqual({ delivered: 0, skipped: 0, canceled: 0, pending: 0, failed: 0 });
  });

  test("totals do not change when retention prunes", async () => {
    const subjectKey = run.subject();
    const email = run.kind("email");
    const webhook = run.kind("webhook");
    const settled = (
      kind: string,
      outcome: "delivered" | "skipped" | "canceled",
    ) =>
      insertRow({
        kind,
        subjectKey,
        deliveryStatus: "settled",
        outcome,
        settledAt: 1_000,
      });

    await Promise.all([
      settled(email, "delivered"),
      settled(email, "delivered"),
      settled(email, "skipped"),
      settled(webhook, "delivered"),
      settled(webhook, "canceled"),
      insertRow({ kind: email, subjectKey }),
      insertRow({ kind: run.kind("other"), subjectKey: run.subject("other") }),
    ]);
    const [dying] = await Promise.all([
      insertRow({ kind: webhook, subjectKey }),
      insertRow({ kind: webhook, subjectKey }),
    ]);
    if (!dying) throw new Error("insert failed");
    await store.deadLetter([{ row: dying, error: "boom" }]);

    const expected = {
      delivered: 3,
      skipped: 1,
      canceled: 1,
      pending: 2,
      failed: 1,
    };
    expect(await countBySubject(db, { subjectKey })).toEqual(expected);

    expect(await store.prune({ kind: email, cutoff: now(), batch: 2 })).toBe(2);
    expect(await countBySubject(db, { subjectKey })).toEqual(expected);
    await store.prune({ kind: email, cutoff: now(), batch: 100 });
    await store.prune({ kind: webhook, cutoff: now(), batch: 100 });
    // Only this suite's dead letter is this old; fresh ones of other suites stay.
    await db
      .update(outboxDeadLetter)
      .set({ diedAt: 1_000 })
      .where(eq(outboxDeadLetter.subjectKey, subjectKey));
    await store.pruneDeadLetters({ cutoff: 2_000, batch: 1000 });
    expect(await countBySubject(db, { subjectKey })).toEqual(expected);

    // runs on a transaction as well
    expect(
      await db.transaction((tx) => countBySubject(tx, { subjectKey })),
    ).toEqual(expected);
  });
});
