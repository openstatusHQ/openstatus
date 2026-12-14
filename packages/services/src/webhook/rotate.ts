import { eq } from "@openstatus/db";
import { webhookEndpoint } from "@openstatus/db/src/schema";
import { rotateSecret } from "@openstatus/webhook";

import { emitAudit } from "../audit";
import { requireScope } from "../auth";
import { type ServiceContext, withTransaction } from "../context";
import { InternalServiceError } from "../errors";
import { requireFeature } from "../features";
import type { WebhookEndpoint } from "../types";
import { endpointAuditSnapshot, getEndpointInWorkspace } from "./internal";
import { WebhookEndpointIdInput } from "./schemas";

/**
 * A new signing secret. The old one becomes `previousSecret` and deliveries
 * are signed with both until `previousSecretExpiresAt` (24 h); a second
 * rotation inside that window drops the secret before it.
 */
export async function rotateWebhookEndpointSecret(args: {
  ctx: ServiceContext;
  input: WebhookEndpointIdInput;
}): Promise<WebhookEndpoint> {
  const { ctx } = args;
  requireScope(ctx, "notifications:write");
  requireFeature(ctx, "webhook-events");
  const input = WebhookEndpointIdInput.parse(args.input);

  return withTransaction(ctx, async (tx) => {
    const existing = await getEndpointInWorkspace({
      tx,
      id: input.id,
      workspaceId: ctx.workspace.id,
    });

    const now = new Date();
    const updated = await tx
      .update(webhookEndpoint)
      .set({ ...rotateSecret(existing.secret, now), updatedAt: now })
      .where(eq(webhookEndpoint.id, existing.id))
      .returning()
      .get();
    if (!updated) {
      throw new InternalServiceError(
        `failed to rotate the secret of webhook endpoint ${existing.id}`,
      );
    }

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
