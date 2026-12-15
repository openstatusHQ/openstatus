import { db as defaultDb, and, eq } from "@openstatus/db";
import {
  event,
  webhookDelivery,
  webhookEndpoint,
} from "@openstatus/db/src/schema";

import { type DB, dbOnlyContext, withTransaction } from "../context";
import { enqueueDeliveries } from "./internal";

export type WebhookFanoutResult =
  | { status: "gone"; reason: "event_not_found" }
  | {
      status: "done";
      /** Written by this run; empty on a re-run, or when nothing subscribes. */
      deliveries: { id: number; endpointId: number }[];
    };

/**
 * Flow step 2, for the `webhook.fanout` handler: one `webhook_delivery`
 * (trigger `event`) and one `webhook.delivery` outbox row per active endpoint
 * of the event's workspace that subscribes to its type. One transaction, and
 * an endpoint that already has a delivery of this event is skipped, so a
 * re-run writes nothing twice.
 */
// oxlint-disable-next-line openstatus/services-mutation-guards -- the delivery side of a recorded event: no actor, and `webhook_delivery` is the log
export async function fanoutEvent(args: {
  eventId: number;
  /** Defaults to the primary client. */
  db?: DB;
}): Promise<WebhookFanoutResult> {
  const db = args.db ?? defaultDb;

  return withTransaction(dbOnlyContext(db), async (tx) => {
    const row = await tx
      .select()
      .from(event)
      .where(eq(event.id, args.eventId))
      .get();
    if (!row) return { status: "gone", reason: "event_not_found" };

    const endpoints = await tx
      .select({
        id: webhookEndpoint.id,
        eventTypes: webhookEndpoint.eventTypes,
      })
      .from(webhookEndpoint)
      .where(
        and(
          eq(webhookEndpoint.workspaceId, row.workspaceId),
          eq(webhookEndpoint.status, "active"),
        ),
      )
      .all();
    const existing = await tx
      .select({ endpointId: webhookDelivery.endpointId })
      .from(webhookDelivery)
      .where(
        and(
          eq(webhookDelivery.eventId, row.id),
          eq(webhookDelivery.trigger, "event"),
        ),
      )
      .all();
    const done = new Set(existing.map((d) => d.endpointId));
    const targets = endpoints.filter(
      (e) => e.eventTypes.includes(row.type) && !done.has(e.id),
    );
    if (targets.length === 0) return { status: "done", deliveries: [] };

    const inserted = await tx
      .insert(webhookDelivery)
      .values(
        targets.map((endpoint) => ({
          workspaceId: row.workspaceId,
          eventId: row.id,
          endpointId: endpoint.id,
          trigger: "event" as const,
        })),
      )
      .returning({
        id: webhookDelivery.id,
        endpointId: webhookDelivery.endpointId,
        workspaceId: webhookDelivery.workspaceId,
      });
    await enqueueDeliveries(tx, inserted);

    return {
      status: "done",
      deliveries: inserted.map(({ id, endpointId }) => ({ id, endpointId })),
    };
  });
}
