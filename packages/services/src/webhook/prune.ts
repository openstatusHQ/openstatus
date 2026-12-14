import { db as defaultDb, and, asc, gt, lte } from "@openstatus/db";
import { event } from "@openstatus/db/src/schema";
import { EVENT_RETENTION_DAYS } from "@openstatus/webhook";

import type { DB } from "../context";

/**
 * Retention: deletes events recorded before `now - retentionDays`, and with
 * them their deliveries (FK cascade). Ids grow with time and `created_at` has
 * no index, so it walks the oldest events by id and deletes by id range, one
 * statement per slice, holding the writer for one slice at most. Stops at the
 * first event inside the window.
 */
// oxlint-disable-next-line openstatus/services-mutation-guards -- scheduled retention across workspaces: no actor, nothing a member did
export async function pruneEvents(
  args: {
    /** Defaults to the primary client. */
    db?: DB;
    now?: Date;
    retentionDays?: number;
    sliceSize?: number;
    /** Start the walk after this event id; by default, at the oldest. */
    afterId?: number;
  } = {},
): Promise<{ deleted: number }> {
  const db = args.db ?? defaultDb;
  const sliceSize = args.sliceSize ?? 500;
  if (!Number.isInteger(sliceSize) || sliceSize < 1) {
    throw new Error(`sliceSize must be a positive integer, got ${sliceSize}`);
  }
  const retentionDays = args.retentionDays ?? EVENT_RETENTION_DAYS;
  // a zero, negative or NaN window would delete events still in retention
  if (!Number.isFinite(retentionDays) || retentionDays < 1) {
    throw new Error(`retentionDays must be >= 1, got ${retentionDays}`);
  }
  const cutoff = new Date(
    (args.now ?? new Date()).getTime() - retentionDays * 24 * 60 * 60 * 1000,
  );

  let after = args.afterId ?? 0;
  let deleted = 0;
  for (;;) {
    const slice = await db
      .select({ id: event.id, createdAt: event.createdAt })
      .from(event)
      .where(gt(event.id, after))
      .orderBy(asc(event.id))
      .limit(sliceSize)
      .all();
    // the leading run only: the range delete must not reach past a newer row
    const firstKept = slice.findIndex((row) => row.createdAt >= cutoff);
    const expired = firstKept === -1 ? slice.length : firstKept;
    const last = slice[expired - 1];
    if (!last) break;

    const removed = await db
      .delete(event)
      .where(and(gt(event.id, after), lte(event.id, last.id)))
      .returning({ id: event.id });
    deleted += removed.length;

    // an event inside the window ends the walk: every later id is newer
    if (expired < slice.length || slice.length < sliceSize) break;
    after = last.id;
  }
  return { deleted };
}
