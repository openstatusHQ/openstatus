import { and, asc, eq, inArray, lt, notInArray, or, sql } from "@openstatus/db";
import {
  outbox,
  outboxDeadLetter,
  outboxSummary,
} from "@openstatus/db/src/schema";

import type { OutboxDb, SettleStatement } from "./db-types";
import { retryRead, withBusyRetry } from "./retry";
import type { OutboxRow, Store } from "./types";

// SQLite dialect. The claim and the retention rollups are the only statements
// written by hand; a Postgres store would replace this module.

const MAX_ERROR_LENGTH = 2000;

const truncate = (error: string) => error.slice(0, MAX_ERROR_LENGTH);

type Equals<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2
    ? true
    : false;
type Assert<T extends true> = T;
// `OutboxRow` is written out in types.ts so the runtime does not import the
// table; this fails to compile when the two drift apart.
type _OutboxRowMatchesTable = Assert<
  Equals<OutboxRow, typeof outbox.$inferSelect>
>;

/**
 * The `outbox` table behind the `Store` the runtime drives. `workspaceIds`
 * limits what it claims and expires, so test suites sharing a database stay apart.
 */
export function createStore(
  db: OutboxDb,
  options: { workspaceIds?: number[] } = {},
): Store {
  /** Runs a non-empty list of statements as one atomic batch. */
  const batch = async (statements: SettleStatement[]) => {
    const [first, ...rest] = statements;
    if (first === undefined) return;
    await withBusyRetry(() => db.batch([first, ...rest]));
  };

  const pending = eq(outbox.deliveryStatus, "pending");
  const { workspaceIds } = options;
  const scope =
    workspaceIds === undefined
      ? sql``
      : sql` AND o.workspace_id IN (${sql.join(
          workspaceIds.map((id) => sql`${id}`),
          sql`, `,
        )})`;

  /** The rows of these kinds the claim may take, as `o`; shared with the probe. */
  const claimable = (kinds: string[], leaseSeconds: number) => {
    const kindList = sql.join(
      kinds.map((kind) => sql`${kind}`),
      sql`, `,
    );
    return sql`SELECT o.id FROM ${outbox} o
              WHERE o.delivery_status = 'pending'
                AND o.kind IN (${kindList})${scope}
                AND o.next_attempt_at <= unixepoch()
                AND o.deadline_at > unixepoch()
                AND (o.locked_until IS NULL OR o.locked_until < unixepoch())
                AND (o.ordering_key IS NULL OR NOT EXISTS (
                  SELECT 1 FROM ${outbox} older
                  WHERE older.ordering_key = o.ordering_key
                    AND older.delivery_status = 'pending'
                    AND older.id < o.id
                    AND older.deadline_at + ${leaseSeconds} > unixepoch()))`;
  };

  return {
    /** The claim's own predicate, ordering check included, read-only. */
    async hasDue({ kinds, leaseSeconds }) {
      if (kinds.length === 0) return false;
      const result = await retryRead(() =>
        db.all<{ one: number }>(sql`${claimable(kinds, leaseSeconds)} LIMIT 1`),
      );
      return result.length > 0;
    },

    /**
     * No older pending row may hold the ordering key, unless it is a lease past
     * its deadline: it can no longer be sending. Database clock, so skewed hosts agree.
     */
    async claim({ workerId, kinds, limit, leaseSeconds }) {
      if (kinds.length === 0 || limit <= 0) return [];
      return withBusyRetry(() =>
        db
          .update(outbox)
          .set({
            lockedBy: workerId,
            lockedUntil: sql`min(unixepoch() + ${leaseSeconds}, ${outbox.deadlineAt})`,
            attempts: sql`${outbox.attempts} + 1`,
          })
          .where(
            sql`${outbox.id} IN (
              ${claimable(kinds, leaseSeconds)}
              ORDER BY o.id LIMIT ${limit})`,
          )
          .returning(),
      );
    },

    /**
     * A row canceled while its send was in flight was still sent, so it is
     * recorded as delivered; a row that is gone (forgotten, moved) is not
     * touched.
     */
    async settleDelivered(ids, extraStatements = []) {
      if (ids.length === 0) return;
      await batch([
        db
          .update(outbox)
          .set({
            deliveryStatus: "settled",
            outcome: "delivered",
            settledAt: sql`unixepoch()`,
            lockedBy: null,
            lockedUntil: null,
          })
          .where(
            and(
              inArray(outbox.id, ids),
              or(pending, eq(outbox.outcome, "canceled")),
            ),
          ),
        ...extraStatements,
      ]);
    },

    /** Like `reschedule`, only rows `workerId` still holds. */
    async settleSkipped(entries, workerId) {
      await batch(
        entries.map((entry) =>
          db
            .update(outbox)
            .set({
              deliveryStatus: "settled",
              outcome: "skipped",
              settledAt: sql`unixepoch()`,
              lockedBy: null,
              lockedUntil: null,
              lastError: truncate(entry.reason),
            })
            .where(
              and(
                eq(outbox.id, entry.id),
                pending,
                eq(outbox.lockedBy, workerId),
              ),
            ),
        ),
      );
    },

    /**
     * Hands rows back with their backoff recorded, on the database clock.
     * `attempts` already counts this claim, so the row carries how many sends
     * it has cost. A row canceled, or reclaimed by a peer, is left alone.
     */
    async reschedule(entries, workerId) {
      await batch(
        entries.map((entry) =>
          db
            .update(outbox)
            .set({
              nextAttemptAt: sql`unixepoch() + ${entry.delaySeconds}`,
              lockedBy: null,
              lockedUntil: null,
              lastError: truncate(entry.error),
            })
            .where(
              and(
                eq(outbox.id, entry.id),
                pending,
                eq(outbox.lockedBy, workerId),
              ),
            ),
        ),
      );
    },

    /** Only leases `workerId` still holds: a peer may have reclaimed the row. */
    async release(ids, workerId) {
      if (ids.length === 0) return;
      await withBusyRetry(() =>
        db
          .update(outbox)
          .set({ lockedBy: null, lockedUntil: null })
          .where(and(inArray(outbox.id, ids), eq(outbox.lockedBy, workerId))),
      );
    },

    /** Every lease `workerId` holds, except rows whose send is in flight. */
    async releaseWorker({ workerId, exceptIds }) {
      await withBusyRetry(() =>
        db
          .update(outbox)
          .set({ lockedBy: null, lockedUntil: null })
          .where(
            exceptIds.length === 0
              ? and(pending, eq(outbox.lockedBy, workerId))
              : and(
                  pending,
                  eq(outbox.lockedBy, workerId),
                  notInArray(outbox.id, exceptIds),
                ),
          ),
      );
    },

    /**
     * Copy and delete both filter on the row still being pending, so a row
     * canceled or moved meanwhile is untouched; only the ids deleted come back.
     */
    async deadLetter(entries) {
      if (entries.length === 0) return [];
      const ids = entries.map(({ row }) => row.id);
      const errors = sql.join(
        entries.map(({ row, error }) => sql`(${row.id}, ${truncate(error)})`),
        sql`, `,
      );
      const stillPending = and(inArray(outbox.id, ids), pending);

      const [, deleted] = await withBusyRetry(() =>
        db.batch([
          db.run(sql`
            WITH errors(outbox_id, final_error) AS (VALUES ${errors})
            INSERT INTO ${outboxDeadLetter}
              (outbox_id, kind, dedup_key, ordering_key, subject_key,
               workspace_id, payload, attempts, final_error, died_at)
            SELECT o.id, o.kind, o.dedup_key, o.ordering_key, o.subject_key,
              o.workspace_id, o.payload, o.attempts, errors.final_error,
              unixepoch()
            FROM ${outbox} o
            JOIN errors ON errors.outbox_id = o.id
            WHERE o.delivery_status = 'pending'
            ON CONFLICT (outbox_id) DO NOTHING`),
          db.delete(outbox).where(stillPending).returning({ id: outbox.id }),
        ]),
      );
      return deleted.map((row) => row.id);
    },

    async listExpired({ before, limit }) {
      return retryRead(() =>
        db
          .select()
          .from(outbox)
          .where(
            and(
              eq(outbox.deliveryStatus, "pending"),
              lt(outbox.deadlineAt, before),
              workspaceIds && inArray(outbox.workspaceId, workspaceIds),
            ),
          )
          .orderBy(asc(outbox.id))
          .limit(limit)
          .all(),
      );
    },

    async settledKinds({ exclude }) {
      const rows = await retryRead(() =>
        db
          .selectDistinct({ kind: outbox.kind })
          .from(outbox)
          .where(
            exclude.length === 0
              ? eq(outbox.deliveryStatus, "settled")
              : and(
                  eq(outbox.deliveryStatus, "settled"),
                  notInArray(outbox.kind, exclude),
                ),
          )
          .all(),
      );
      return rows.map((row) => row.kind);
    },

    /**
     * Rollup and delete filter alike in one transaction, so the rollup counts
     * exactly the rows deleted, and rows another machine pruned count nothing.
     */
    async prune({ kind, cutoff, batch: size }) {
      const candidates = await retryRead(() =>
        db
          .select({ id: outbox.id })
          .from(outbox)
          .where(
            and(
              eq(outbox.kind, kind),
              eq(outbox.deliveryStatus, "settled"),
              lt(outbox.settledAt, cutoff),
            ),
          )
          .orderBy(asc(outbox.settledAt))
          .limit(size)
          .all(),
      );
      if (candidates.length === 0) return 0;
      const ids = candidates.map((row) => row.id);
      const settled = and(
        inArray(outbox.id, ids),
        eq(outbox.deliveryStatus, "settled"),
      );

      const [, deleted] = await withBusyRetry(() =>
        db.batch([
          db.run(sql`
            INSERT INTO ${outboxSummary}
              (subject_key, kind, workspace_id, delivered, skipped, canceled, failed, updated_at)
            SELECT subject_key, kind, max(workspace_id),
              sum(outcome = 'delivered'), sum(outcome = 'skipped'),
              sum(outcome = 'canceled'), 0, unixepoch()
            FROM ${outbox}
            WHERE ${settled}
            GROUP BY subject_key, kind
            ON CONFLICT (subject_key, kind) DO UPDATE SET
              delivered = delivered + excluded.delivered,
              skipped = skipped + excluded.skipped,
              canceled = canceled + excluded.canceled,
              workspace_id = coalesce(workspace_id, excluded.workspace_id),
              updated_at = excluded.updated_at`),
          db.delete(outbox).where(settled).returning({ id: outbox.id }),
        ]),
      );
      return deleted.length;
    },

    /** The same as `prune`, for dead letters, rolled into `failed`. */
    async pruneDeadLetters({ cutoff, batch: size }) {
      const candidates = await retryRead(() =>
        db
          .select({ id: outboxDeadLetter.id })
          .from(outboxDeadLetter)
          .where(lt(outboxDeadLetter.diedAt, cutoff))
          .orderBy(asc(outboxDeadLetter.diedAt))
          .limit(size)
          .all(),
      );
      if (candidates.length === 0) return 0;
      const ids = inArray(
        outboxDeadLetter.id,
        candidates.map((row) => row.id),
      );

      const [, deleted] = await withBusyRetry(() =>
        db.batch([
          db.run(sql`
            INSERT INTO ${outboxSummary}
              (subject_key, kind, workspace_id, delivered, skipped, canceled, failed, updated_at)
            SELECT subject_key, kind, max(workspace_id), 0, 0, 0, count(*), unixepoch()
            FROM ${outboxDeadLetter}
            WHERE ${ids}
            GROUP BY subject_key, kind
            ON CONFLICT (subject_key, kind) DO UPDATE SET
              failed = failed + excluded.failed,
              workspace_id = coalesce(workspace_id, excluded.workspace_id),
              updated_at = excluded.updated_at`),
          db
            .delete(outboxDeadLetter)
            .where(ids)
            .returning({ id: outboxDeadLetter.id }),
        ]),
      );
      return deleted.length;
    },
  };
}
