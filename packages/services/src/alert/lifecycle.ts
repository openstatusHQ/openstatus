import { and, eq, lt, sql } from "@openstatus/db";
import {
  type Alert,
  type AlertSource,
  type NativeAlert,
  alert,
} from "@openstatus/db/src/schema";
import {
  type AlertTriggerSignal,
  matchEscalationTriggers,
} from "@openstatus/escalation";

import { deepEqual, emitAudit } from "../audit/emit";
import type { DB, ServiceContext } from "../context";
import { InternalServiceError } from "../errors";
import {
  loadAlertTriggeredEscalationPaths,
  resolveEscalationForAlert,
  startEscalationForAlert,
  syncEscalationLiveStateForAlert,
} from "../escalation/internal";
import { isRetryableDbError } from "../retry";
import type { EscalationPath } from "../types";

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

function toAlertTriggerSignal(
  source: AlertSource,
  alertRow: Alert,
  now: Date,
): AlertTriggerSignal {
  return {
    sourceId: source.id,
    sourceKind: source.kind,
    sourceName: source.name,
    dedupKey: alertRow.dedupKey,
    title: alertRow.title,
    summary: alertRow.description,
    severity: alertRow.severity,
    sourceUrl: alertRow.sourceUrl,
    labels: alertRow.labels ?? {},
    triggeredAt: alertRow.firstSeenAt.toISOString(),
    now,
  };
}

async function triggerMatchingPaths(args: {
  tx: DB;
  ctx: ServiceContext;
  source: AlertSource;
  alert: Alert;
  candidatePaths: readonly EscalationPath[];
  now: Date;
}): Promise<number> {
  if (args.candidatePaths.length === 0) return 0;
  const signal = toAlertTriggerSignal(args.source, args.alert, args.now);
  let started = 0;
  for (const path of args.candidatePaths) {
    try {
      const match = await matchEscalationTriggers(path.definition, signal);
      if (!match.matched) continue;
      const res = await startEscalationForAlert({
        tx: args.tx,
        ctx: args.ctx,
        path,
        alert: args.alert,
        source: args.source,
        match,
        now: args.now,
      });
      if (res.started) started += 1;
    } catch (err) {
      if (isRetryableDbError(err)) throw err;
      console.warn("escalation alert trigger failed", {
        pathId: path.id,
        alertId: args.alert.id,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }
  return started;
}

/** Matches the signal to the source's firing alert of its dedup key and applies it. */
export async function applyNativeAlert(args: {
  tx: DB;
  ctx: ServiceContext;
  source: AlertSource;
  signal: Signal;
  candidatePaths?: readonly EscalationPath[];
  escalations?: { started: number };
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
  const now = new Date();
  if (native.action === "trigger") {
    const candidatePaths =
      args.candidatePaths ??
      (await loadAlertTriggeredEscalationPaths(tx, source.workspaceId));

    if (firing) {
      const updated = await repeatAlert({ tx, existing: firing, signal });
      const severityChanged = updated.severity !== firing.severity;
      const labelsChanged = !deepEqual(
        updated.labels ?? {},
        firing.labels ?? {},
      );
      if (severityChanged || labelsChanged) {
        await syncEscalationLiveStateForAlert({
          tx,
          ctx,
          alert: updated,
          now,
        });
        const started = await triggerMatchingPaths({
          tx,
          ctx,
          source,
          alert: updated,
          candidatePaths,
          now,
        });
        if (args.escalations) args.escalations.started += started;
      }
      return "updated";
    }
    const created = await openAlert({
      tx,
      ctx,
      source,
      signal: { ...signal, alert: native },
    });
    const started = await triggerMatchingPaths({
      tx,
      ctx,
      source,
      alert: created,
      candidatePaths,
      now,
    });
    if (args.escalations) args.escalations.started += started;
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
}): Promise<Alert> {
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
  return created;
}

/** A repeat of a firing alert: not audited, the alert only counts it. */
async function repeatAlert(args: {
  tx: DB;
  existing: Alert;
  signal: Signal;
}): Promise<Alert> {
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
    .returning()
    .get();
  if (!updated) throw new InternalServiceError("Failed to update alert");
  return updated;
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
  await resolveEscalationForAlert({
    tx,
    ctx,
    alert: updated,
    expired,
    now: at,
  });
  return updated;
}
