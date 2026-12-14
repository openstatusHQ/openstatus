import { inArray } from "@openstatus/db";
import {
  outbox,
  outboxDeadLetter,
  outboxSummary,
} from "@openstatus/db/src/schema";

import type { OutboxDb, OutboxTx } from "./db-types";

/** Keys per statement: well under SQLite's bound-parameter limit. */
export const FORGET_CHUNK_SIZE = 500;

/** Splits `items` into runs of at most `size`, in order. */
export function chunk<T>(items: readonly T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
}

/**
 * Every status, so nothing pending is sent. A send already in flight still
 * completes; its settle then finds no row and writes nothing.
 */
export async function forget(
  tx: OutboxTx | OutboxDb,
  args: { subjectKey: string },
): Promise<void> {
  await forgetMany(tx, { subjectKeys: [args.subjectKey] });
}

/**
 * Chunked, so deleting a page with hundreds of updates holds the write
 * transaction for a few round trips, not three statements per update.
 */
export async function forgetMany(
  tx: OutboxTx | OutboxDb,
  args: { subjectKeys: readonly string[] },
): Promise<void> {
  const keys = [...new Set(args.subjectKeys)];
  for (const part of chunk(keys, FORGET_CHUNK_SIZE)) {
    await tx.delete(outbox).where(inArray(outbox.subjectKey, part));
    await tx
      .delete(outboxDeadLetter)
      .where(inArray(outboxDeadLetter.subjectKey, part));
    await tx
      .delete(outboxSummary)
      .where(inArray(outboxSummary.subjectKey, part));
  }
}
