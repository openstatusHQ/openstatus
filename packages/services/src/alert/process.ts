import {
  AlertAdapterError,
  decodeBody,
  getPreset,
  mapEvent,
} from "@openstatus/alert-adapter";
import { and, db as defaultDb, eq } from "@openstatus/db";
import {
  type AlertEventResult,
  type AlertEventStatus,
  alertEvent,
  alertSource,
} from "@openstatus/db/src/schema";

import { type DB, withTransaction } from "../context";
import { loadAlertTriggeredEscalationPaths } from "../escalation/internal";
import { alertSourceContext, sourceMapping } from "./internal";
import { applyNativeAlert } from "./lifecycle";

export type ProcessAlertEventResult = {
  status: AlertEventStatus;
  result: AlertEventResult | null;
  escalationsStarted?: number;
};

// oxlint-disable-next-line openstatus/services-mutation-guards -- ingest bookkeeping on the event row, not audited
async function failEvent(
  db: DB,
  eventId: number,
  error: string,
): Promise<ProcessAlertEventResult> {
  await db
    .update(alertEvent)
    .set({ status: "failed", error, processedAt: new Date() })
    .where(and(eq(alertEvent.id, eventId), eq(alertEvent.status, "accepted")));
  return { status: "failed", result: null };
}

/** Fails an event still `accepted`, e.g. once its outbox row dead-letters. */
export async function markAlertEventFailed(args: {
  eventId: number;
  error: string;
  db?: DB;
}): Promise<void> {
  await failEvent(args.db ?? defaultDb, args.eventId, args.error);
}

/**
 * Maps an `accepted` event and applies its alerts in order, as the source.
 * Any other status returns as it is; `null` when the event is gone. A body
 * that does not map fails the event: retrying would not change it.
 */
// oxlint-disable-next-line openstatus/services-mutation-guards -- the ingest worker acting as the source; each alert it opens or resolves is audited
export async function processAlertEvent(args: {
  eventId: number;
  db?: DB;
}): Promise<ProcessAlertEventResult | null> {
  const db = args.db ?? defaultDb;
  const row = await db
    .select({ event: alertEvent, source: alertSource })
    .from(alertEvent)
    .innerJoin(alertSource, eq(alertSource.id, alertEvent.sourceId))
    .where(eq(alertEvent.id, args.eventId))
    .get();
  if (!row) return null;
  const { event, source } = row;
  if (event.status !== "accepted") {
    return { status: event.status, result: event.result };
  }

  const preset = getPreset(source.kind);
  if (!preset) return failEvent(db, event.id, `Unknown kind ${source.kind}.`);
  const mapping = sourceMapping(source, preset);
  if (!mapping) {
    return failEvent(db, event.id, "The source has no mapping yet.");
  }
  if (event.body === null) {
    return failEvent(db, event.id, "The event has no body.");
  }

  let mapped: ReturnType<typeof mapEvent>;
  try {
    mapped = mapEvent({
      mapping,
      body: decodeBody(source.decode, event.body),
      headers: event.headers ?? {},
    });
  } catch (error) {
    if (error instanceof AlertAdapterError) {
      return failEvent(db, event.id, error.message);
    }
    throw error;
  }

  const ctx = await alertSourceContext({ source, db });
  const result = await withTransaction(ctx, async (tx) => {
    // a run that overlaps this one (an outbox retry) claims nothing
    const claimed = await tx
      .update(alertEvent)
      .set({ status: "processed", processedAt: new Date() })
      .where(
        and(eq(alertEvent.id, event.id), eq(alertEvent.status, "accepted")),
      )
      .returning({ id: alertEvent.id })
      .get();
    if (!claimed) return null;
    const counts: AlertEventResult = {
      opened: 0,
      updated: 0,
      resolved: 0,
      ignored: mapped.ignored,
    };
    const candidatePaths = await loadAlertTriggeredEscalationPaths(
      tx,
      source.workspaceId,
    );
    const escalations = { started: 0 };
    for (const native of mapped.alerts) {
      const outcome = await applyNativeAlert({
        tx,
        ctx: { ...ctx, db: tx },
        source,
        signal: {
          eventId: event.id,
          receivedAt: event.receivedAt,
          alert: native,
        },
        candidatePaths,
        escalations,
      });
      counts[outcome] += 1;
    }
    await tx
      .update(alertEvent)
      .set({ result: counts })
      .where(eq(alertEvent.id, event.id));
    return { counts, escalationsStarted: escalations.started };
  });
  if (!result) {
    const current = await db
      .select({ status: alertEvent.status, result: alertEvent.result })
      .from(alertEvent)
      .where(eq(alertEvent.id, event.id))
      .get();
    return current ?? null;
  }
  return {
    status: "processed",
    result: result.counts,
    ...(result.escalationsStarted > 0
      ? { escalationsStarted: result.escalationsStarted }
      : {}),
  };
}
