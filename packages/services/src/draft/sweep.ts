import { and, asc, db as defaultDb, eq, inArray, lte } from "@openstatus/db";
import { DRAFT_RETENTION_MS, draft } from "@openstatus/db/src/schema";

import { emitAudit } from "../audit";
import { type DB, withTransaction } from "../context";
import { emitEvent } from "../webhook/emit";
import { systemContext } from "../workspace/system-context";
import { discardRow } from "./internal";

/** Rows of each kind one run handles; the next run takes the rest. */
const SWEEP_BATCH = 200;

/** How long an expired draft can still be reopened before it is discarded. */
export const DRAFT_EXPIRED_GRACE_MS = 7 * 24 * 60 * 60 * 1000;

/** Discards drafts expired for longer than the grace, and deletes settled drafts past their retention. */
// oxlint-disable-next-line openstatus/services-mutation-guards -- scheduled expiry and retention across workspaces: no actor to check; every row it changes is audited
export async function sweepDrafts(
  args: {
    db?: DB;
    now?: Date;
    batch?: number;
    /** Only this workspace's drafts; by default, every workspace's. */
    workspaceId?: number;
  } = {},
): Promise<{ expired: number; deleted: number }> {
  const db = args.db ?? defaultDb;
  const now = args.now ?? new Date();
  const batch = args.batch ?? SWEEP_BATCH;
  const inScope =
    args.workspaceId !== undefined
      ? eq(draft.workspaceId, args.workspaceId)
      : undefined;

  const lapsed = new Date(now.getTime() - DRAFT_EXPIRED_GRACE_MS);
  const overdue = await db
    .select({ id: draft.id, workspaceId: draft.workspaceId })
    .from(draft)
    .where(
      and(inScope, eq(draft.status, "pending"), lte(draft.expiresAt, lapsed)),
    )
    .orderBy(asc(draft.id))
    .limit(batch)
    .all();

  let expired = 0;
  for (const { id, workspaceId } of overdue) {
    const ctx = await systemContext(workspaceId, "draft-sweep", { db });
    const done = await withTransaction({ ...ctx, db }, async (tx) => {
      const row = await tx.select().from(draft).where(eq(draft.id, id)).get();
      // reopened or settled since the query
      if (
        !row ||
        row.status !== "pending" ||
        row.expiresAt.getTime() > lapsed.getTime()
      ) {
        return false;
      }
      await discardRow(tx, { ...ctx, db: tx }, row, null, "expired");
      return true;
    });
    if (done) expired += 1;
  }

  const cutoff = new Date(now.getTime() - DRAFT_RETENTION_MS);
  const settled = ["published", "discarded"] as const;
  const aged = await db
    .select({ id: draft.id, workspaceId: draft.workspaceId })
    .from(draft)
    .where(
      and(
        inScope,
        inArray(draft.status, settled),
        lte(draft.updatedAt, cutoff),
      ),
    )
    .orderBy(asc(draft.id))
    .limit(batch)
    .all();

  let deleted = 0;
  for (const { id, workspaceId } of aged) {
    const ctx = await systemContext(workspaceId, "draft-sweep", { db });
    const done = await withTransaction({ ...ctx, db }, async (tx) => {
      const row = await tx.select().from(draft).where(eq(draft.id, id)).get();
      if (
        !row ||
        row.status === "pending" ||
        row.updatedAt.getTime() > cutoff.getTime()
      ) {
        return false;
      }
      await tx.delete(draft).where(eq(draft.id, row.id));
      const txCtx = { ...ctx, db: tx };
      await emitAudit(tx, txCtx, {
        action: "draft.delete",
        entityType: "draft",
        entityId: row.id,
        before: row,
        metadata: { verb: row.verb },
      });
      await emitEvent(tx, txCtx, {
        type: "draft.deleted",
        data: { draft: String(row.id) },
      });
      return true;
    });
    if (done) deleted += 1;
  }

  return { expired, deleted };
}
