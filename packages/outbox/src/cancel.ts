import { and, eq, sql } from "@openstatus/db";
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
