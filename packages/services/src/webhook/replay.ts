import { and, eq } from "@openstatus/db";
import { event, webhookDelivery } from "@openstatus/db/src/schema";

import { emitAudit } from "../audit";
import { requireScope } from "../auth";
import { type ServiceContext, withTransaction } from "../context";
import { NotFoundError, PreconditionFailedError } from "../errors";
import { requireFeature } from "../features";
import type { WebhookDeliveryListItem } from "./deliveries";
import {
  deliveryAuditSnapshot,
  enqueueDeliveries,
  getEndpointInWorkspace,
} from "./internal";
import { WebhookDeliveryIdInput } from "./schemas";

/**
 * Send a delivery's event to its endpoint again, as a new delivery (trigger
 * `replay`) with its own id, so its own `webhook-id`. Only once the original
 * has settled, and only while the endpoint is active. Returns the new
 * delivery with the type of the event it sends.
 */
export async function replayWebhookDelivery(args: {
  ctx: ServiceContext;
  input: WebhookDeliveryIdInput;
}): Promise<WebhookDeliveryListItem> {
  const { ctx } = args;
  requireScope(ctx, "notifications:write");
  requireFeature(ctx, "webhook-events");
  const input = WebhookDeliveryIdInput.parse(args.input);

  return withTransaction(ctx, async (tx) => {
    const row = await tx
      .select({ delivery: webhookDelivery, eventType: event.type })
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
    const original = row.delivery;
    if (original.status === "pending") {
      throw new PreconditionFailedError(
        `Webhook delivery ${original.id} is still pending`,
      );
    }
    const endpoint = await getEndpointInWorkspace({
      tx,
      id: original.endpointId,
      workspaceId: ctx.workspace.id,
    });
    if (endpoint.status !== "active") {
      throw new PreconditionFailedError(
        `Webhook endpoint ${endpoint.id} is disabled; enable it to replay`,
      );
    }

    const replay = await tx
      .insert(webhookDelivery)
      .values({
        workspaceId: ctx.workspace.id,
        eventId: original.eventId,
        endpointId: endpoint.id,
        trigger: "replay",
      })
      .returning()
      .get();
    await enqueueDeliveries(tx, [replay]);

    await emitAudit(tx, ctx, {
      action: "webhook_delivery.create",
      entityType: "webhook_delivery",
      entityId: replay.id,
      after: deliveryAuditSnapshot(replay),
      metadata: { replayOf: original.id },
    });

    return { ...replay, eventType: row.eventType };
  });
}
