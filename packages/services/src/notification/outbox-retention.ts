import { db as defaultDb, lt } from "@openstatus/db";
import {
  monitorTransition,
  notificationOutbox,
} from "@openstatus/db/src/schema";

import type { DrizzleClient } from "../context";

/** Deletes outbox rows and transition decisions created before their cutoffs (unix seconds), atomically. */
// oxlint-disable-next-line openstatus/services-mutation-guards -- retention of delivery bookkeeping with no actor; nothing a workspace configured is removed
export async function pruneNotificationOutbox(args: {
  outboxCutoff: number;
  decisionCutoff: number;
  db?: DrizzleClient;
}): Promise<{ outboxDeleted: number; decisionsDeleted: number }> {
  const db = args.db ?? defaultDb;
  const [outboxDeleted, decisionsDeleted] = await db.batch([
    // Pending rows older than the retention window are unreachable: the
    // delivery deadline is minutes, not weeks.
    db
      .delete(notificationOutbox)
      .where(lt(notificationOutbox.createdAt, args.outboxCutoff))
      .returning({ id: notificationOutbox.id }),
    db
      .delete(monitorTransition)
      .where(lt(monitorTransition.createdAt, args.decisionCutoff))
      .returning({ id: monitorTransition.id }),
  ]);
  return {
    outboxDeleted: outboxDeleted.length,
    decisionsDeleted: decisionsDeleted.length,
  };
}
