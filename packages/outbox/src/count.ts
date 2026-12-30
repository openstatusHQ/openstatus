import { type SQLWrapper, sql } from "@openstatus/db";
import {
  outbox,
  outboxDeadLetter,
  outboxSummary,
} from "@openstatus/db/src/schema";

import type { OutboxDb, OutboxTx } from "./db-types";
import type { SubjectCounts } from "./types";

/**
 * Summary plus `outbox` plus `outbox_dead_letter`: a row is in exactly one, so
 * pruning does not change the totals. One statement, so all read one state.
 */
export async function countBySubject(
  db: OutboxDb | OutboxTx,
  args: { subjectKey: string },
): Promise<SubjectCounts> {
  const key = args.subjectKey;
  const summed = (column: SQLWrapper) =>
    sql`(SELECT coalesce(sum(${column}), 0) FROM ${outboxSummary} WHERE ${outboxSummary.subjectKey} = ${key})`;
  const settled = (outcome: "delivered" | "skipped" | "canceled") =>
    sql`(SELECT count(*) FROM ${outbox} WHERE ${outbox.subjectKey} = ${key} AND ${outbox.deliveryStatus} = 'settled' AND ${outbox.outcome} = ${outcome})`;

  const row = await db.get<Record<keyof SubjectCounts, number | null>>(sql`
    SELECT
      ${summed(outboxSummary.delivered)} + ${settled("delivered")} AS delivered,
      ${summed(outboxSummary.skipped)} + ${settled("skipped")} AS skipped,
      ${summed(outboxSummary.canceled)} + ${settled("canceled")} AS canceled,
      (SELECT count(*) FROM ${outbox} WHERE ${outbox.subjectKey} = ${key} AND ${outbox.deliveryStatus} = 'pending') AS pending,
      ${summed(outboxSummary.failed)} + (SELECT count(*) FROM ${outboxDeadLetter} WHERE ${outboxDeadLetter.subjectKey} = ${key}) AS failed
  `);

  return {
    delivered: Number(row?.delivered ?? 0),
    skipped: Number(row?.skipped ?? 0),
    canceled: Number(row?.canceled ?? 0),
    pending: Number(row?.pending ?? 0),
    failed: Number(row?.failed ?? 0),
  };
}
