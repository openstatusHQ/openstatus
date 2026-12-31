import { and, desc, eq, sql } from "@openstatus/db";
import { event, webhookDelivery } from "@openstatus/db/src/schema";
import { buildPayload } from "@openstatus/webhook";

import { requireScope } from "../auth";
import { type ServiceContext, getReadDb } from "../context";
import { NotFoundError } from "../errors";
import type { EventRecord, WebhookDelivery } from "../types";
import { getEndpointInWorkspace } from "./internal";
import { ListWebhookDeliveriesInput, WebhookDeliveryIdInput } from "./schemas";

/** A delivery with the type of the event it sent. */
export type WebhookDeliveryListItem = WebhookDelivery & { eventType: string };

export type WebhookDeliveryDetail = {
  delivery: WebhookDelivery;
  event: EventRecord;
  /** The exact body every attempt of this delivery sends and signs. */
  payload: string;
};

/**
 * One endpoint's deliveries, newest first. A delivery that lands between two
 * requests shifts every offset by one, so a caller that appends pages sees the
 * last row of one page again on the next.
 */
export async function listWebhookDeliveries(args: {
  ctx: ServiceContext;
  input: ListWebhookDeliveriesInput;
}): Promise<{ data: WebhookDeliveryListItem[]; totalSize: number }> {
  const { ctx } = args;
  requireScope(ctx, "notifications:read");
  const input = ListWebhookDeliveriesInput.parse(args.input);
  const db = getReadDb(ctx);

  const endpoint = await getEndpointInWorkspace({
    tx: db,
    id: input.endpointId,
    workspaceId: ctx.workspace.id,
  });

  const where = eq(webhookDelivery.endpointId, endpoint.id);
  const rows = await db
    .select({ delivery: webhookDelivery, eventType: event.type })
    .from(webhookDelivery)
    .innerJoin(event, eq(event.id, webhookDelivery.eventId))
    .where(where)
    .orderBy(desc(webhookDelivery.id))
    .limit(input.limit)
    .offset(input.offset)
    .all();

  // A short page is the last page, so the count is only needed for a full one.
  let totalSize = input.offset + rows.length;
  if (rows.length === input.limit || (rows.length === 0 && input.offset > 0)) {
    const countRow = await db
      .select({ count: sql<number>`count(*)` })
      .from(webhookDelivery)
      .where(where)
      .get();
    totalSize = countRow?.count ?? totalSize;
  }

  return {
    data: rows.map((row) => ({ ...row.delivery, eventType: row.eventType })),
    totalSize,
  };
}

/** A delivery with its event and the body its attempts send. */
export async function getWebhookDelivery(args: {
  ctx: ServiceContext;
  input: WebhookDeliveryIdInput;
}): Promise<WebhookDeliveryDetail> {
  const { ctx } = args;
  requireScope(ctx, "notifications:read");
  const input = WebhookDeliveryIdInput.parse(args.input);
  const db = getReadDb(ctx);

  const row = await db
    .select({ delivery: webhookDelivery, event })
    .from(webhookDelivery)
    .innerJoin(event, eq(event.id, webhookDelivery.eventId))
    .where(
      and(
        eq(webhookDelivery.id, input.id),
        eq(webhookDelivery.workspaceId, ctx.workspace.id),
      ),
    )
    .get();
  if (!row) throw new NotFoundError("webhook_delivery", input.id);

  return {
    delivery: row.delivery,
    event: row.event,
    payload: buildPayload(row.event),
  };
}
