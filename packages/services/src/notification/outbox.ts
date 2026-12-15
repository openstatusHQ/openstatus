import {
  and,
  db as defaultDb,
  eq,
  inArray,
  lt,
  notInArray,
  sql,
} from "@openstatus/db";
import {
  monitor,
  monitorIncidentTable,
  notification,
  notificationDeadLetter,
  notificationOutbox,
  notificationTrigger,
  notificationsToMonitors,
  outbox,
} from "@openstatus/db/src/schema";
import type { SettleStatement } from "@openstatus/outbox";

import { withBusyRetry } from "../retry";
import { monitorNotification, monitorNotificationOrderingKey } from "./kinds";

// Outbox rows are delivery bookkeeping written by the drainer, with no actor:
// the writes below carry no scope check or audit row.

export type OutboxRow = typeof notificationOutbox.$inferSelect;

const MAX_ERROR_LENGTH = 2000;

/**
 * Claims only the oldest pending row per (monitor, notification), so an alert
 * and the recovery behind it can never be delivered out of order, including
 * across machines.
 */
// oxlint-disable-next-line openstatus/services-mutation-guards -- outbox lease taken by the drainer, no actor to scope or audit
export async function claimOutboxRows(args: {
  workerId: string;
  limit: number;
  leaseSeconds: number;
  monitorIds?: number[];
}): Promise<OutboxRow[]> {
  const { workerId, limit, leaseSeconds, monitorIds } = args;
  const scope =
    monitorIds === undefined
      ? sql``
      : sql` AND o.monitor_id IN (${sql.join(
          monitorIds.map((id) => sql`${id}`),
          sql`, `,
        )})`;

  return withBusyRetry(() =>
    defaultDb
      .update(notificationOutbox)
      .set({
        lockedBy: workerId,
        lockedUntil: sql`min(unixepoch() + ${leaseSeconds}, ${notificationOutbox.deadlineAt})`,
        attempts: sql`${notificationOutbox.attempts} + 1`,
      })
      .where(
        sql`${notificationOutbox.id} IN (
          SELECT o.id FROM ${notificationOutbox} o
          WHERE o.delivery_status = 'pending'
            AND o.next_attempt_at <= unixepoch()
            AND o.deadline_at > unixepoch()${scope}
            AND (o.locked_until IS NULL OR o.locked_until < unixepoch())
            AND NOT EXISTS (
              SELECT 1 FROM ${notificationOutbox} older
              WHERE older.monitor_id = o.monitor_id
                AND older.notification_id = o.notification_id
                AND older.delivery_status = 'pending'
                AND older.id < o.id)
          ORDER BY o.id LIMIT ${limit})`,
      )
      .returning(),
  );
}

/** Monitor, notification and incident rows behind claimed outbox rows, in one batch. */
export async function loadOutboxDeliveryRows(args: {
  monitorIds: number[];
  notificationIds: number[];
  incidentIds: number[];
}) {
  const { monitorIds, notificationIds, incidentIds } = args;
  const [monitors, notifications, incidents] = await withBusyRetry(() =>
    defaultDb.batch([
      defaultDb.select().from(monitor).where(inArray(monitor.id, monitorIds)),
      defaultDb
        .select()
        .from(notification)
        .where(inArray(notification.id, notificationIds)),
      defaultDb
        .select()
        .from(monitorIncidentTable)
        .where(
          incidentIds.length === 0
            ? sql`1 = 0`
            : inArray(monitorIncidentTable.id, incidentIds),
        ),
    ]),
  );
  return { monitors, notifications, incidents };
}

/** Settles delivered rows and writes their triggers in one atomic batch. */
// oxlint-disable-next-line openstatus/services-mutation-guards -- delivery bookkeeping with no actor; the notification itself is the record
export async function settleDeliveredOutboxRows(
  rows: Pick<
    OutboxRow,
    "id" | "monitorId" | "notificationId" | "cronTimestamp"
  >[],
): Promise<void> {
  if (rows.length === 0) return;
  const ids = rows.map((row) => row.id);

  await withBusyRetry(() =>
    defaultDb.batch([
      defaultDb
        .update(notificationOutbox)
        .set({
          deliveryStatus: "settled",
          outcome: "delivered",
          deliveredAt: Math.floor(Date.now() / 1000),
          lockedBy: null,
          lockedUntil: null,
        })
        .where(inArray(notificationOutbox.id, ids)),
      defaultDb
        .insert(notificationTrigger)
        .values(
          rows.map((row) => ({
            monitorId: row.monitorId,
            notificationId: row.notificationId,
            cronTimestamp: row.cronTimestamp,
          })),
        )
        .onConflictDoNothing(),
    ]),
  );
}

// oxlint-disable-next-line openstatus/services-mutation-guards -- delivery bookkeeping with no actor; the reason is kept on the row
export async function settleSkippedOutboxRows(
  entries: { id: number; reason: string }[],
): Promise<void> {
  const [first, ...rest] = entries.map((entry) =>
    defaultDb
      .update(notificationOutbox)
      .set({
        deliveryStatus: "settled",
        outcome: "skipped",
        lockedBy: null,
        lockedUntil: null,
        lastError: entry.reason,
      })
      .where(eq(notificationOutbox.id, entry.id)),
  );
  if (first === undefined) return;
  await withBusyRetry(() => defaultDb.batch([first, ...rest]));
}

/**
 * Hands rows back with their backoff recorded. `attempts` already counts this
 * claim, so the row carries how many sends it has cost across every worker.
 */
// oxlint-disable-next-line openstatus/services-mutation-guards -- delivery bookkeeping with no actor; the error is kept on the row
export async function rescheduleOutboxRows(
  entries: { id: number; error: string; nextAttemptAt: number }[],
): Promise<void> {
  const [first, ...rest] = entries.map((entry) =>
    defaultDb
      .update(notificationOutbox)
      .set({
        nextAttemptAt: entry.nextAttemptAt,
        lockedBy: null,
        lockedUntil: null,
        lastError: entry.error.slice(0, MAX_ERROR_LENGTH),
      })
      .where(eq(notificationOutbox.id, entry.id)),
  );
  if (first === undefined) return;
  await withBusyRetry(() => defaultDb.batch([first, ...rest]));
}

// oxlint-disable-next-line openstatus/services-mutation-guards -- releases the drainer's own lease, no actor to scope or audit
export async function releaseOutboxRows(ids: number[]): Promise<void> {
  if (ids.length === 0) return;
  await withBusyRetry(() =>
    defaultDb
      .update(notificationOutbox)
      .set({ lockedBy: null, lockedUntil: null })
      .where(inArray(notificationOutbox.id, ids)),
  );
}

/** Every lease `workerId` holds, except rows whose send is still in flight. */
// oxlint-disable-next-line openstatus/services-mutation-guards -- releases the drainer's own leases on shutdown, no actor to scope or audit
export async function releaseWorkerOutboxClaims(args: {
  workerId: string;
  exceptIds: number[];
}): Promise<void> {
  const { workerId, exceptIds } = args;
  await withBusyRetry(() =>
    defaultDb
      .update(notificationOutbox)
      .set({ lockedBy: null, lockedUntil: null })
      .where(
        exceptIds.length === 0
          ? eq(notificationOutbox.lockedBy, workerId)
          : and(
              eq(notificationOutbox.lockedBy, workerId),
              notInArray(notificationOutbox.id, exceptIds),
            ),
      ),
  );
}

/** Moves rows to the dead-letter table, insert and delete in one atomic batch. */
// oxlint-disable-next-line openstatus/services-mutation-guards -- delivery bookkeeping with no actor; the dead letter is the record
export async function deadLetterOutboxRows(
  entries: { row: OutboxRow; error: string }[],
): Promise<void> {
  if (entries.length === 0) return;
  const diedAt = Math.floor(Date.now() / 1000);

  await withBusyRetry(() =>
    defaultDb.batch([
      defaultDb.insert(notificationDeadLetter).values(
        entries.map(({ row, error }) => ({
          outboxId: row.id,
          dedupKey: row.dedupKey,
          monitorId: row.monitorId,
          workspaceId: row.workspaceId,
          notificationId: row.notificationId,
          provider: row.provider,
          eventType: row.eventType,
          fromStatus: row.fromStatus,
          toStatus: row.toStatus,
          cronTimestamp: row.cronTimestamp,
          incidentId: row.incidentId,
          payload: row.payload,
          attempts: row.attempts,
          finalError: error.slice(0, MAX_ERROR_LENGTH),
          diedAt,
        })),
      ),
      defaultDb.delete(notificationOutbox).where(
        inArray(
          notificationOutbox.id,
          entries.map(({ row }) => row.id),
        ),
      ),
    ]),
  );
}

/** Pending rows whose deadline passed before `before` (unix seconds). */
export async function listExpiredOutboxRows(args: {
  before: number;
  limit: number;
}): Promise<OutboxRow[]> {
  return withBusyRetry(() =>
    defaultDb
      .select()
      .from(notificationOutbox)
      .where(
        and(
          eq(notificationOutbox.deliveryStatus, "pending"),
          lt(notificationOutbox.deadlineAt, args.before),
        ),
      )
      .limit(args.limit)
      .all(),
  );
}

// oxlint-disable-next-line openstatus/services-mutation-guards -- drops rows the drainer never owned, no actor to scope or audit
export async function discardOutboxRows(ids: number[]): Promise<void> {
  if (ids.length === 0) return;
  await withBusyRetry(() =>
    defaultDb
      .delete(notificationOutbox)
      .where(inArray(notificationOutbox.id, ids)),
  );
}

// While a workspace moves between `notification_outbox` and the generic
// `outbox`, one channel can have pending rows in both. Each drainer waits for
// the other store's rows, so a recovery cannot overtake its alert. Removed
// with the legacy store.

export type AlertChannel = { monitorId: number; notificationId: number };

export function alertChannelKey(channel: AlertChannel): string {
  return `${channel.monitorId}:${channel.notificationId}`;
}

/**
 * The oldest pending row of each channel in `notification_outbox`, as its
 * `cron_timestamp`. A row waits only for an older one in the other store:
 * waiting for any would deadlock the two drainers on each other.
 */
export async function oldestPendingInLegacyOutbox(
  channels: AlertChannel[],
): Promise<Map<string, number>> {
  if (channels.length === 0) return new Map();
  const wanted = new Set(channels.map(alertChannelKey));
  const rows = await withBusyRetry(() =>
    defaultDb
      .select({
        monitorId: notificationOutbox.monitorId,
        notificationId: notificationOutbox.notificationId,
        oldest: sql<number>`min(${notificationOutbox.cronTimestamp})`,
      })
      .from(notificationOutbox)
      .where(
        and(
          eq(notificationOutbox.deliveryStatus, "pending"),
          // an expired row is never sent: nothing to wait for
          sql`${notificationOutbox.deadlineAt} > unixepoch()`,
          inArray(notificationOutbox.monitorId, [
            ...new Set(channels.map((channel) => channel.monitorId)),
          ]),
        ),
      )
      .groupBy(notificationOutbox.monitorId, notificationOutbox.notificationId)
      .all(),
  );
  return new Map(
    rows
      .map((row) => [alertChannelKey(row), row.oldest] as const)
      .filter(([key]) => wanted.has(key)),
  );
}

/** The same for pending `monitor.notification` rows in the generic `outbox`. */
export async function oldestPendingInGenericOutbox(
  channels: AlertChannel[],
): Promise<Map<string, number>> {
  if (channels.length === 0) return new Map();
  const keys = new Map(
    channels.map((channel) => [
      monitorNotificationOrderingKey(channel.monitorId, channel.notificationId),
      alertChannelKey(channel),
    ]),
  );
  const rows = await withBusyRetry(() =>
    defaultDb
      .select({
        orderingKey: outbox.orderingKey,
        oldest: sql<number>`min(json_extract(${outbox.payload}, '$.cronTimestamp'))`,
      })
      .from(outbox)
      .where(
        and(
          eq(outbox.kind, monitorNotification.kind),
          eq(outbox.deliveryStatus, "pending"),
          sql`${outbox.deadlineAt} > unixepoch()`,
          inArray(outbox.orderingKey, [...keys.keys()]),
        ),
      )
      .groupBy(outbox.orderingKey)
      .all(),
  );
  const oldest = new Map<string, number>();
  for (const row of rows) {
    const key = row.orderingKey ? keys.get(row.orderingKey) : undefined;
    if (key !== undefined) oldest.set(key, row.oldest);
  }
  return oldest;
}

/** Channels among `channels` still attached to their monitor. */
export async function listAttachedAlertChannels(
  channels: AlertChannel[],
): Promise<Set<string>> {
  if (channels.length === 0) return new Set();
  const rows = await withBusyRetry(() =>
    defaultDb
      .select({
        monitorId: notificationsToMonitors.monitorId,
        notificationId: notificationsToMonitors.notificationId,
      })
      .from(notificationsToMonitors)
      .where(
        inArray(notificationsToMonitors.monitorId, [
          ...new Set(channels.map((channel) => channel.monitorId)),
        ]),
      )
      .all(),
  );
  return new Set(rows.map(alertChannelKey));
}

/**
 * The `notification_trigger` rows of delivered alerts, as statements for the
 * settle batch. Guarded by existence: the monitor or the notification can be
 * deleted mid-send, and a foreign key failure would undo the settle.
 */
export function notificationTriggerStatements(
  rows: (AlertChannel & { cronTimestamp: number })[],
): SettleStatement[] {
  return rows.map((row) =>
    defaultDb.run(sql`
      INSERT INTO ${notificationTrigger} (monitor_id, notification_id, cron_timestamp)
      SELECT ${monitor.id}, ${notification.id}, ${row.cronTimestamp}
      FROM ${monitor}, ${notification}
      WHERE ${monitor.id} = ${row.monitorId}
        AND ${notification.id} = ${row.notificationId}
      ON CONFLICT DO NOTHING
    `),
  );
}
