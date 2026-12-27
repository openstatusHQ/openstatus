import { and, eq, lt, sql } from "@openstatus/db";
import {
  type Alert,
  type AlertSource,
  type NativeAlert,
  alert,
} from "@openstatus/db/src/schema";

import { emitAudit } from "../audit";
import type { DB, ServiceContext } from "../context";
import { InternalServiceError } from "../errors";

type Signal<A extends NativeAlert = NativeAlert> = {
  eventId: number;
  receivedAt: Date;
  alert: A;
};

type TriggerAlert = Extract<NativeAlert, { action: "trigger" }>;

const OCCURRED_AT_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

// The sender's own time, unless it would backdate or future-date the alert.
function firstSeenAt(signal: Signal): Date {
  const occurredAt = signal.alert.occurredAt?.getTime();
  const receivedAt = signal.receivedAt.getTime();
  if (
    occurredAt === undefined ||
    occurredAt > receivedAt ||
    occurredAt < receivedAt - OCCURRED_AT_MAX_AGE_MS
  ) {
    return signal.receivedAt;
  }
  return new Date(occurredAt);
}

type AlertOutcome = "opened" | "updated" | "resolved" | "ignored";

/** Matches the signal to the source's firing alert of its dedup key and applies it. */
export async function applyNativeAlert(args: {
  tx: DB;
  ctx: ServiceContext;
  source: AlertSource;
  signal: Signal;
}): Promise<AlertOutcome> {
  const { tx, ctx, source, signal } = args;
  const firing = await tx
    .select()
    .from(alert)
    .where(
      and(
        eq(alert.sourceId, source.id),
        eq(alert.dedupKey, signal.alert.dedupKey),
        eq(alert.status, "firing"),
      ),
    )
    .get();

  const native = signal.alert;
  if (native.action === "trigger") {
    if (firing) {
      await repeatAlert({ tx, existing: firing, signal });
      return "updated";
    }
    await openAlert({ tx, ctx, source, signal: { ...signal, alert: native } });
    return "opened";
  }
  // a replayed resolve older than the alert's latest trigger does not end it
  if (!firing || firing.lastSeenAt > signal.receivedAt) return "ignored";
  await resolveFiringAlert({
    tx,
    ctx,
    existing: firing,
    at: signal.receivedAt,
    eventId: signal.eventId,
    expired: false,
  });
  return "resolved";
}

async function openAlert(args: {
  tx: DB;
  ctx: ServiceContext;
  source: AlertSource;
  signal: Signal<TriggerAlert>;
}): Promise<void> {
  const { tx, ctx, source, signal } = args;
  const native = signal.alert;
  const created = await tx
    .insert(alert)
    .values({
      workspaceId: source.workspaceId,
      sourceId: source.id,
      dedupKey: native.dedupKey,
      severity: native.severity ?? "minor",
      title: native.title,
      description: native.description ?? null,
      sourceUrl: native.sourceUrl ?? null,
      labels: native.labels ?? null,
      firstSeenAt: firstSeenAt(signal),
      lastSeenAt: signal.receivedAt,
      firstEventId: signal.eventId,
      lastEventId: signal.eventId,
    })
    .returning()
    .get();
  if (!created) throw new InternalServiceError("Failed to open alert");
  await emitAudit(tx, ctx, {
    action: "alert.create",
    entityType: "alert",
    entityId: created.id,
    after: created,
  });
}

/** A repeat of a firing alert: not audited, the alert only counts it. */
async function repeatAlert(args: {
  tx: DB;
  existing: Alert;
  signal: Signal;
}): Promise<void> {
  const { tx, existing, signal } = args;
  const native = signal.alert;
  const updated = await tx
    .update(alert)
    .set({
      severity: native.severity ?? existing.severity,
      title: native.title ?? existing.title,
      description: native.description ?? existing.description,
      sourceUrl: native.sourceUrl ?? existing.sourceUrl,
      labels: native.labels ?? existing.labels,
      eventCount: sql`${alert.eventCount} + 1`,
      // a replayed event keeps its own time, which can be the older one
      lastSeenAt: sql`max(${alert.lastSeenAt}, ${Math.floor(signal.receivedAt.getTime() / 1000)})`,
      lastEventId: signal.eventId,
      updatedAt: new Date(),
    })
    .where(eq(alert.id, existing.id))
    .returning({ id: alert.id })
    .get();
  if (!updated) throw new InternalServiceError("Failed to update alert");
}

/**
 * By the sender (`expired: false`) or by the expiry sweep, which passes
 * `staleBefore`; `null` when it no longer fires or was seen since.
 */
export async function resolveFiringAlert(args: {
  tx: DB;
  ctx: ServiceContext;
  existing: Alert;
  at: Date;
  eventId: number | null;
  expired: boolean;
  staleBefore?: Date;
}): Promise<Alert | null> {
  const { tx, ctx, existing, at, eventId, expired, staleBefore } = args;
  const updated = await tx
    .update(alert)
    .set({
      status: "resolved",
      resolvedAt: at,
      expired,
      ...(eventId !== null ? { lastEventId: eventId } : {}),
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(alert.id, existing.id),
        eq(alert.status, "firing"),
        staleBefore ? lt(alert.lastSeenAt, staleBefore) : undefined,
      ),
    )
    .returning()
    .get();
  if (!updated) return null;
  await emitAudit(tx, ctx, {
    action: "alert.update",
    entityType: "alert",
    entityId: updated.id,
    before: existing,
    after: updated,
  });
  return updated;
}
