import { event, webhookDelivery } from "@openstatus/db/src/schema";
import { TEST_EVENT_TYPE } from "@openstatus/webhook";

import { emitAudit } from "../audit";
import { requireScope } from "../auth";
import { type ServiceContext, withTransaction } from "../context";
import { PreconditionFailedError } from "../errors";
import { requireFeature } from "../features";
import type { EventRecord, WebhookDelivery } from "../types";
import {
  deliveryAuditSnapshot,
  enqueueDeliveries,
  getEndpointInWorkspace,
} from "./internal";
import { WebhookEndpointIdInput } from "./schemas";

/**
 * Record a `webhook.test` event and send it to this endpoint only, whatever
 * types it subscribes to. The endpoint must be active.
 */
export async function sendWebhookTestEvent(args: {
  ctx: ServiceContext;
  input: WebhookEndpointIdInput;
}): Promise<{ event: EventRecord; delivery: WebhookDelivery }> {
  const { ctx } = args;
  requireScope(ctx, "notifications:write");
  requireFeature(ctx, "webhook-events");
  const input = WebhookEndpointIdInput.parse(args.input);

  return withTransaction(ctx, async (tx) => {
    const endpoint = await getEndpointInWorkspace({
      tx,
      id: input.id,
      workspaceId: ctx.workspace.id,
    });
    if (endpoint.status !== "active") {
      throw new PreconditionFailedError(
        `Webhook endpoint ${endpoint.id} is disabled; enable it to send a test event`,
      );
    }

    const testEvent = await tx
      .insert(event)
      .values({
        workspaceId: ctx.workspace.id,
        type: TEST_EVENT_TYPE,
        data: {},
      })
      .returning()
      .get();
    const delivery = await tx
      .insert(webhookDelivery)
      .values({
        workspaceId: ctx.workspace.id,
        eventId: testEvent.id,
        endpointId: endpoint.id,
        trigger: "test",
      })
      .returning()
      .get();
    await enqueueDeliveries(tx, [delivery]);

    await emitAudit(tx, ctx, {
      action: "webhook_delivery.create",
      entityType: "webhook_delivery",
      entityId: delivery.id,
      after: deliveryAuditSnapshot(delivery),
    });

    return { event: testEvent, delivery };
  });
}
