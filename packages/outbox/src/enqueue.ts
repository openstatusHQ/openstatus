import { sql } from "@openstatus/db";
import { outbox } from "@openstatus/db/src/schema";

import type { OutboxDb, OutboxTx } from "./db-types";
import type { EnqueueInput, KindDefinition } from "./types";

// 17 columns a row; stays well under SQLite's bound-parameter limit.
const CHUNK = 200;

/**
 * A dedup key is unique among rows still in `outbox` only: once a row is
 * dead-lettered or pruned by retention, the same key can be enqueued again.
 */
export async function enqueue<TPayload>(
  tx: OutboxTx | OutboxDb,
  kind: KindDefinition<TPayload>,
  // The payload type comes from the kind alone, so a mismatch fails to compile.
  input: NoInfer<EnqueueInput<TPayload> | EnqueueInput<TPayload>[]>,
): Promise<number[]> {
  const inputs = Array.isArray(input) ? input : [input];
  // Parse everything before writing anything.
  const values = inputs.map((row) => {
    const delay = row.delaySeconds ?? 0;
    const deadline = row.deadlineSeconds ?? kind.deadlineSeconds;
    if (!Number.isInteger(delay) || delay < 0) {
      throw new Error(
        `enqueue(${JSON.stringify(kind.kind)}): \`delaySeconds\` must be a non-negative integer`,
      );
    }
    if (!Number.isInteger(deadline) || deadline <= 0) {
      throw new Error(
        `enqueue(${JSON.stringify(kind.kind)}): \`deadlineSeconds\` must be a positive integer`,
      );
    }
    return {
      kind: kind.kind,
      dedupKey: row.dedupKey,
      subjectKey: row.subjectKey,
      orderingKey: row.orderingKey ?? null,
      workspaceId: row.workspaceId ?? null,
      payload: kind.payload.parse(row.payload),
      nextAttemptAt: sql<number>`unixepoch() + ${delay}`,
      // The deadline counts from the first attempt, not from the enqueue: a
      // delayed row with a short deadline must still be claimable.
      deadlineAt: sql<number>`unixepoch() + ${delay + deadline}`,
      createdAt: sql<number>`unixepoch()`,
    };
  });

  const inserts = [];
  for (let start = 0; start < values.length; start += CHUNK) {
    inserts.push(
      tx
        .insert(outbox)
        .values(values.slice(start, start + CHUNK))
        .onConflictDoNothing({ target: outbox.dedupKey })
        .returning({ id: outbox.id }),
    );
  }
  const [first, ...rest] = inserts;
  if (first === undefined) return [];
  // Outside a transaction the chunks go as one batch, so they commit together.
  const results =
    "batch" in tx
      ? await tx.batch([first, ...rest])
      : await Promise.all(inserts.map((insert) => insert));
  return results.flatMap((rows) => rows.map((row) => row.id));
}
