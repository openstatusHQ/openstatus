import { and, desc, eq, lt } from "@openstatus/db";
import { event, webhookDelivery } from "@openstatus/db/src/schema";
import { buildPayload } from "@openstatus/webhook";

import { requireScope } from "../auth";
import { type ServiceContext, getReadDb } from "../context";
import { NotFoundError } from "../errors";
import { requireFeature } from "../features";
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
 * One endpoint's deliveries, newest first. Pass the previous page's
 * `nextCursor` as `cursor`; it is `null` on the last page.
 */
export async function listWebhookDeliveries(args: {
  ctx: ServiceContext;
  input: ListWebhookDeliveriesInput;
}): Promise<{ data: WebhookDeliveryListItem[]; nextCursor: number | null }> {
  const { ctx } = args;
  requireScope(ctx, "notifications:read");
  requireFeature(ctx, "webhook-events");
  const input = ListWebhookDeliveriesInput.parse(args.input);
  const db = getReadDb(ctx);

  const endpoint = await getEndpointInWorkspace({
    tx: db,
    id: input.endpointId,
    workspaceId: ctx.workspace.id,
  });

  const rows = await db
    .select({ delivery: webhookDelivery, eventType: event.type })
    .from(webhookDelivery)
    .innerJoin(event, eq(event.id, webhookDelivery.eventId))
    .where(
      and(
        eq(webhookDelivery.endpointId, endpoint.id),
        input.cursor !== undefined
          ? lt(webhookDelivery.id, input.cursor)
          : undefined,
      ),
    )
    .orderBy(desc(webhookDelivery.id))
    .limit(input.limit + 1)
    .all();

  const page = rows.slice(0, input.limit);
  const last = page.at(-1);
  return {
    data: page.map((row) => ({ ...row.delivery, eventType: row.eventType })),
    nextCursor: rows.length > input.limit && last ? last.delivery.id : null,
  };
}

/** A delivery with its event and the body its attempts send. */
export async function getWebhookDelivery(args: {
  ctx: ServiceContext;
  input: WebhookDeliveryIdInput;
}): Promise<WebhookDeliveryDetail> {
  const { ctx } = args;
  requireScope(ctx, "notifications:read");
  requireFeature(ctx, "webhook-events");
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
