import { and, db as defaultDb, eq, isNotNull, lt, sql } from "@openstatus/db";
import { alert, alertEvent, alertSource } from "@openstatus/db/src/schema";

import { type DB, withTransaction } from "../context";
import { systemContext } from "../workspace/system-context";
import { resolveFiringAlert } from "./lifecycle";

const DAY_MS = 24 * 60 * 60 * 1000;
const EVENT_RETENTION_MS = 7 * DAY_MS;
const BODIES_KEPT_PER_STATUS = 50;

/**
 * Expires stale firing alerts, deletes events older than 7 days, and keeps
 * the bodies of each source's latest 50 processed and 50 failed events.
 */
// oxlint-disable-next-line openstatus/services-mutation-guards -- scheduled expiry and retention across workspaces; each expired alert is audited
export async function sweepAlerts(
  args: { db?: DB; now?: Date } = {},
): Promise<{ expired: number; deleted: number; trimmed: number }> {
  const db = args.db ?? defaultDb;
  const now = args.now ?? new Date();
  const nowSeconds = Math.floor(now.getTime() / 1000);

  const stale = await db
    .select({ alert, source: alertSource })
    .from(alert)
    .innerJoin(alertSource, eq(alertSource.id, alert.sourceId))
    .where(
      and(
        eq(alert.status, "firing"),
        isNotNull(alertSource.expireAfterMinutes),
        sql`${alert.lastSeenAt} < ${nowSeconds} - ${alertSource.expireAfterMinutes} * 60`,
      ),
    )
    .all();

  let expired = 0;
  for (const { alert: existing, source } of stale) {
    const ctx = await systemContext(existing.workspaceId, "alert-sweep", {
      db,
    });
    const staleBefore = new Date(
      (nowSeconds - (source.expireAfterMinutes ?? 0) * 60) * 1000,
    );
    const resolved = await withTransaction({ ...ctx, db }, (tx) =>
      resolveFiringAlert({
        tx,
        ctx: { ...ctx, db: tx },
        existing,
        at: now,
        eventId: null,
        expired: true,
        staleBefore,
      }),
    );
    if (resolved) expired += 1;
  }

  const deleted = await db
    .delete(alertEvent)
    .where(
      lt(alertEvent.receivedAt, new Date(now.getTime() - EVENT_RETENTION_MS)),
    );

  // sources quiet for a day were trimmed by an earlier run
  const activeSince = Math.floor((now.getTime() - DAY_MS) / 1000);
  const trimmed = await db.run(sql`
    UPDATE alert_event SET body = NULL
    WHERE body IS NOT NULL AND id IN (
      SELECT id FROM (
        SELECT e.id, ROW_NUMBER() OVER (
          PARTITION BY e.source_id, e.status ORDER BY e.id DESC
        ) AS position
        FROM alert_event e
        JOIN alert_source s ON s.id = e.source_id
        WHERE e.status IN ('processed', 'failed')
          AND e.body IS NOT NULL
          AND s.last_received_at > ${activeSince}
      ) WHERE position > ${BODIES_KEPT_PER_STATUS}
    )
  `);

  return {
    expired,
    deleted: deleted.rowsAffected,
    trimmed: trimmed.rowsAffected,
  };
}
