import { db, inArray } from "@openstatus/db";
import { outbox } from "@openstatus/db/src/schema";
import { afterAll, describe, expect, test } from "vitest";
import { z } from "zod";

import { enqueue } from "../enqueue";
import { defineKind } from "../kind";
import { now, testRun } from "./fixtures";

const run = testRun("enqueue");
afterAll(() => run.cleanup());

const kind = defineKind({
  kind: run.kind("a"),
  lane: "test",
  payload: z.object({ updateId: z.number() }),
  deadlineSeconds: 600,
  retentionDays: 7,
});

const rowsOf = (ids: number[]) =>
  db.select().from(outbox).where(inArray(outbox.id, ids)).all();

describe("defineKind", () => {
  test("returns the definition frozen", () => {
    expect(Object.isFrozen(kind)).toBe(true);
    expect(kind.deadlineSeconds).toBe(600);
  });

  test("rejects a definition that cannot work", () => {
    const base = {
      kind: "k",
      lane: "l",
      payload: z.object({}),
      deadlineSeconds: 60,
      retentionDays: 7,
    };
    expect(() => defineKind({ ...base, kind: "" })).toThrow(/kind/);
    expect(() => defineKind({ ...base, lane: " " })).toThrow(/lane/);
    expect(() => defineKind({ ...base, deadlineSeconds: 0 })).toThrow(
      /deadlineSeconds/,
    );
    expect(() => defineKind({ ...base, deadlineSeconds: 1.5 })).toThrow(
      /deadlineSeconds/,
    );
    expect(() => defineKind({ ...base, retentionDays: -1 })).toThrow(
      /retentionDays/,
    );
    expect(() =>
      // @ts-expect-error -- not a zod schema
      defineKind({ ...base, payload: {} }),
    ).toThrow(/payload/);
    expect(() =>
      defineKind({ ...base, backoff: { baseSeconds: 0, capSeconds: 30 } }),
    ).toThrow(/backoff/);
    expect(() =>
      defineKind({ ...base, backoff: { baseSeconds: 60, capSeconds: 30 } }),
    ).toThrow(/backoff/);
    expect(() =>
      defineKind({ ...base, backoff: { baseSeconds: 1.5, capSeconds: 30 } }),
    ).toThrow(/backoff/);
    expect(() =>
      defineKind({ ...base, backoff: { baseSeconds: 60, capSeconds: 90.5 } }),
    ).toThrow(/backoff/);
  });

  test("carries a backoff only when one is given", () => {
    expect("backoff" in kind).toBe(false);
    const nullBackoff = defineKind({
      kind: "k",
      lane: "l",
      payload: z.object({}),
      deadlineSeconds: 60,
      retentionDays: 7,
      // @ts-expect-error -- a caller outside TypeScript may pass null
      backoff: null,
    });
    expect("backoff" in nullBackoff).toBe(false);
    const slow = defineKind({
      kind: "k",
      lane: "l",
      payload: z.object({}),
      deadlineSeconds: 60,
      retentionDays: 7,
      backoff: { baseSeconds: 60, capSeconds: 3600 },
    });
    expect(slow.backoff).toEqual({ baseSeconds: 60, capSeconds: 3600 });
    expect(Object.isFrozen(slow.backoff)).toBe(true);
  });
});

describe("enqueue", () => {
  test("writes rows with the kind's deadline and returns their ids", async () => {
    const before = now();
    const ids = await enqueue(db, kind, [
      {
        dedupKey: crypto.randomUUID(),
        subjectKey: run.subject(),
        orderingKey: "o",
        payload: { updateId: 1 },
      },
      {
        dedupKey: crypto.randomUUID(),
        subjectKey: run.subject(),
        payload: { updateId: 2 },
        delaySeconds: 120,
        deadlineSeconds: 30,
      },
    ]);
    expect(ids).toHaveLength(2);

    const [first, second] = (await rowsOf(ids)).sort((a, b) => a.id - b.id);
    expect(first).toMatchObject({
      kind: kind.kind,
      orderingKey: "o",
      workspaceId: null,
      payload: { updateId: 1 },
      deliveryStatus: "pending",
      attempts: 0,
    });
    expect(first?.nextAttemptAt).toBeGreaterThanOrEqual(before - 5);
    expect(first?.nextAttemptAt).toBeLessThanOrEqual(now() + 5);
    expect((first?.deadlineAt ?? 0) - (first?.createdAt ?? 0)).toBe(600);
    expect(second?.orderingKey).toBeNull();
    expect((second?.nextAttemptAt ?? 0) - (second?.createdAt ?? 0)).toBe(120);
    // The deadline counts from the first attempt, not from the enqueue.
    expect((second?.deadlineAt ?? 0) - (second?.nextAttemptAt ?? 0)).toBe(30);
  });

  test("rejects a delay or deadline that cannot work, and writes nothing", async () => {
    const dedupKey = crypto.randomUUID();
    const row = (overrides: {
      delaySeconds?: number;
      deadlineSeconds?: number;
    }) => ({
      dedupKey,
      subjectKey: run.subject(),
      payload: { updateId: 6 },
      ...overrides,
    });
    await expect(enqueue(db, kind, row({ delaySeconds: -1 }))).rejects.toThrow(
      /delaySeconds/,
    );
    await expect(enqueue(db, kind, row({ delaySeconds: 1.5 }))).rejects.toThrow(
      /delaySeconds/,
    );
    await expect(
      enqueue(db, kind, row({ deadlineSeconds: 0 })),
    ).rejects.toThrow(/deadlineSeconds/);
    await expect(
      enqueue(db, kind, row({ deadlineSeconds: 2.5 })),
    ).rejects.toThrow(/deadlineSeconds/);
    const written = await db
      .select()
      .from(outbox)
      .where(inArray(outbox.dedupKey, [dedupKey]))
      .all();
    expect(written).toEqual([]);
  });

  test("a dedup key already written is one row", async () => {
    const input = {
      dedupKey: crypto.randomUUID(),
      subjectKey: run.subject(),
      payload: { updateId: 3 },
    };
    const [id] = await enqueue(db, kind, input);
    expect(id).toBeTypeOf("number");
    expect(await enqueue(db, kind, input)).toEqual([]);
    expect(await enqueue(db, kind, [input, input])).toEqual([]);
  });

  test("an invalid payload throws and writes nothing", async () => {
    const dedupKey = crypto.randomUUID();
    const wrong = {
      dedupKey: crypto.randomUUID(),
      subjectKey: run.subject(),
      payload: { updateId: "nope" },
    };
    await expect(
      enqueue(db, kind, [
        { dedupKey, subjectKey: run.subject(), payload: { updateId: 4 } },
        wrong as unknown as {
          dedupKey: string;
          subjectKey: string;
          payload: { updateId: number };
        },
      ]),
    ).rejects.toThrow();
    const written = await db
      .select()
      .from(outbox)
      .where(inArray(outbox.dedupKey, [dedupKey]))
      .all();
    expect(written).toEqual([]);
  });

  test("runs on the transaction it is given", async () => {
    const dedupKey = crypto.randomUUID();
    await expect(
      db.transaction(async (tx) => {
        await enqueue(tx, kind, {
          dedupKey,
          subjectKey: run.subject(),
          payload: { updateId: 5 },
        });
        throw new Error("rollback");
      }),
    ).rejects.toThrow("rollback");
    const written = await db
      .select()
      .from(outbox)
      .where(inArray(outbox.dedupKey, [dedupKey]))
      .all();
    expect(written).toEqual([]);
  });

  test("an empty list writes nothing", async () => {
    expect(await enqueue(db, kind, [])).toEqual([]);
  });
});
