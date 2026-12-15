import { eq } from "@openstatus/db";
import { webhookEndpoint } from "@openstatus/db/src/schema";

import { emitAudit } from "../audit";
import { requireScope } from "../auth";
import { type ServiceContext, withTransaction } from "../context";
import { InternalServiceError } from "../errors";
import type { WebhookEndpoint } from "../types";
import {
  abandonPendingDeliveries,
  endpointAuditSnapshot,
  getEndpointInWorkspace,
} from "./internal";
import { UpdateWebhookEndpointInput } from "./schemas";

/**
 * Edit url, description and event types, and disable or re-enable. Disabling
 * here is `manual`: its pending deliveries are canceled and fail. Re-enabling
 * clears the reason, whatever disabled it; deliveries that failed meanwhile
 * stay failed and can be replayed.
 */
export async function updateWebhookEndpoint(args: {
  ctx: ServiceContext;
  input: UpdateWebhookEndpointInput;
}): Promise<WebhookEndpoint> {
  const { ctx } = args;
  requireScope(ctx, "notifications:write");
  const input = UpdateWebhookEndpointInput.parse(args.input);

  return withTransaction(ctx, async (tx) => {
    const existing = await getEndpointInWorkspace({
      tx,
      id: input.id,
      workspaceId: ctx.workspace.id,
    });

    const now = new Date();
    const patch: Partial<typeof webhookEndpoint.$inferInsert> = {
      updatedAt: now,
    };
    if (input.url !== undefined) patch.url = input.url;
    if (input.description !== undefined) patch.description = input.description;
    if (input.eventTypes !== undefined) patch.eventTypes = input.eventTypes;

    const disabling =
      input.status === "disabled" && existing.status !== "disabled";
    if (disabling) {
      patch.status = "disabled";
      patch.disabledReason = "manual";
      patch.disabledAt = now;
    }
    if (input.status === "active" && existing.status !== "active") {
      patch.status = "active";
      patch.disabledReason = null;
      patch.disabledAt = null;
    }

    const updated = await tx
      .update(webhookEndpoint)
      .set(patch)
      .where(eq(webhookEndpoint.id, existing.id))
      .returning()
      .get();
    if (!updated) {
      throw new InternalServiceError(
        `failed to update webhook endpoint ${existing.id}`,
      );
    }
    if (disabling) await abandonPendingDeliveries(tx, existing.id, "manual");

    await emitAudit(tx, ctx, {
      action: "webhook_endpoint.update",
      entityType: "webhook_endpoint",
      entityId: updated.id,
      before: endpointAuditSnapshot(existing),
      after: endpointAuditSnapshot(updated),
    });

    return updated;
  });
}
