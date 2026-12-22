import { getPreset, verifyRequest } from "@openstatus/alert-adapter";
import { and, count, db as defaultDb, desc, eq, gt, or } from "@openstatus/db";
import { alertEvent, alertSource } from "@openstatus/db/src/schema";

import { type DB, dbOnlyContext, withTransaction } from "../context";
import { InternalServiceError } from "../errors";
import { isFeatureEnabled } from "../features";
import {
  insertAcceptedEvent,
  lowerCaseHeaders,
  storedHeaders,
} from "./internal";

const REJECTED_PER_DAY = 100;
const REJECTED_EVENTS_READ = 2 * REJECTED_PER_DAY;
const DAY_MS = 24 * 60 * 60 * 1000;

export type ReceiveAlertEventResult =
  | { kind: "not-found" }
  | { kind: "rejected" }
  | { kind: "accepted"; eventId: number };

/**
 * The ingest write, authenticated by the URL token alone. An unknown token, a
 * wrong kind, a disabled source and a workspace without the feature all read
 * as `not-found`.
 */
// oxlint-disable-next-line openstatus/services-mutation-guards -- system ingest authenticated by the source token; the alerts an event opens or resolves are audited
export async function receiveAlertEvent(args: {
  kind: string;
  token: string;
  headers: Record<string, string>;
  rawBody: string;
  db?: DB;
}): Promise<ReceiveAlertEventResult> {
  const db = args.db ?? defaultDb;
  const now = new Date();
  const source = await db
    .select()
    .from(alertSource)
    .where(
      or(
        eq(alertSource.token, args.token),
        and(
          eq(alertSource.previousToken, args.token),
          gt(alertSource.previousTokenExpiresAt, now),
        ),
      ),
    )
    .get();
  const preset = source ? getPreset(source.kind) : undefined;
  if (
    !source ||
    !preset ||
    source.kind !== args.kind ||
    source.status !== "active" ||
    !isFeatureEnabled({ id: source.workspaceId }, "alerts")
  ) {
    return { kind: "not-found" };
  }

  const headers = lowerCaseHeaders(args.headers);
  const kept = storedHeaders(source, preset, headers);
  const verified = await verifyRequest({
    verify: source.verify,
    signingSecret: source.signingSecret,
    headers,
    rawBody: args.rawBody,
  });
  if (!verified.ok) {
    await withTransaction(dbOnlyContext(db), async (tx) => {
      // only the source's newest events are read, never its whole history
      const latest = tx
        .select({
          status: alertEvent.status,
          receivedAt: alertEvent.receivedAt,
        })
        .from(alertEvent)
        .where(eq(alertEvent.sourceId, source.id))
        .orderBy(desc(alertEvent.id))
        .limit(REJECTED_EVENTS_READ)
        .as("latest");
      const recent = await tx
        .select({ count: count() })
        .from(latest)
        .where(
          and(
            eq(latest.status, "rejected"),
            gt(latest.receivedAt, new Date(now.getTime() - DAY_MS)),
          ),
        )
        .get();
      if ((recent?.count ?? 0) >= REJECTED_PER_DAY) return;
      // no delivery id: a forged request must not claim the real delivery's
      await tx.insert(alertEvent).values({
        workspaceId: source.workspaceId,
        sourceId: source.id,
        headers: kept,
        status: "rejected",
        error: verified.reason,
      });
    });
    return { kind: "rejected" };
  }

  const deliveryId = preset.deliveryIdHeader
    ? (headers[preset.deliveryIdHeader] ?? null)
    : null;

  const eventId = await withTransaction(dbOnlyContext(db), async (tx) => {
    const created = await insertAcceptedEvent(tx, {
      workspaceId: source.workspaceId,
      sourceId: source.id,
      deliveryId,
      headers: kept,
      body: args.rawBody,
    });
    if (!created) {
      // only the delivery id index can conflict: a repeated delivery
      const existing =
        deliveryId === null
          ? undefined
          : await tx
              .select({ id: alertEvent.id })
              .from(alertEvent)
              .where(
                and(
                  eq(alertEvent.sourceId, source.id),
                  eq(alertEvent.deliveryId, deliveryId),
                ),
              )
              .get();
      if (!existing) {
        throw new InternalServiceError("Failed to record alert event");
      }
      return existing.id;
    }
    await tx
      .update(alertSource)
      .set({ lastReceivedAt: now })
      .where(eq(alertSource.id, source.id));
    return created.id;
  });

  return { kind: "accepted", eventId };
}
