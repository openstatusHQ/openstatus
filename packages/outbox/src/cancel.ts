import { and, eq, inArray, sql } from "@openstatus/db";
import { outbox } from "@openstatus/db/src/schema";

import type { OutboxDb, OutboxTx } from "./db-types";

/**
 * Keeps the record, unlike `forget`. A leased row is canceled too: if its send
 * then succeeds it is recorded as `delivered`; if it fails it is not dead-lettered.
 */
export async function cancel(
  tx: OutboxTx | OutboxDb,
  args: { subjectKey: string },
): Promise<number> {
  const canceled = await tx
    .update(outbox)
    .set({
      deliveryStatus: "settled",
      outcome: "canceled",
      settledAt: sql`unixepoch()`,
      lockedBy: null,
      lockedUntil: null,
    })
    .where(
      and(
        eq(outbox.subjectKey, args.subjectKey),
        eq(outbox.deliveryStatus, "pending"),
      ),
    )
    .returning({ id: outbox.id });
  return canceled.length;
}

const CANCEL_CHUNK_SIZE = 200;

/** `cancel` for many subjects, chunked: a few round trips, not one per subject. */
export async function cancelMany(
  tx: OutboxTx | OutboxDb,
  args: { subjectKeys: readonly string[] },
): Promise<number> {
  const keys = [...new Set(args.subjectKeys)];
  let canceled = 0;
  for (let start = 0; start < keys.length; start += CANCEL_CHUNK_SIZE) {
    const rows = await tx
      .update(outbox)
      .set({
        deliveryStatus: "settled",
        outcome: "canceled",
        settledAt: sql`unixepoch()`,
        lockedBy: null,
        lockedUntil: null,
      })
      .where(
        and(
          inArray(
            outbox.subjectKey,
            keys.slice(start, start + CANCEL_CHUNK_SIZE),
          ),
          eq(outbox.deliveryStatus, "pending"),
        ),
      )
      .returning({ id: outbox.id });
    canceled += rows.length;
  }
  return canceled;
}
