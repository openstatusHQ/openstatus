import { eq } from "@openstatus/db";
import { webhookEndpoint } from "@openstatus/db/src/schema";
import { forget } from "@openstatus/outbox";

import { emitAudit } from "../audit";
import { requireScope } from "../auth";
import { type ServiceContext, withTransaction } from "../context";
import { requireFeature } from "../features";
import { endpointAuditSnapshot, getEndpointInWorkspace } from "./internal";
import { webhookEndpointSubjectKey } from "./kinds";
import { WebhookEndpointIdInput } from "./schemas";

/**
 * Delete an endpoint. Its deliveries cascade; its outbox rows are forgotten
 * in the same transaction, so nothing more is sent to it.
 */
export async function deleteWebhookEndpoint(args: {
  ctx: ServiceContext;
  input: WebhookEndpointIdInput;
}): Promise<void> {
  const { ctx } = args;
  requireScope(ctx, "notifications:write");
  requireFeature(ctx, "webhook-events");
  const input = WebhookEndpointIdInput.parse(args.input);

  await withTransaction(ctx, async (tx) => {
    const existing = await getEndpointInWorkspace({
      tx,
      id: input.id,
      workspaceId: ctx.workspace.id,
    });

    await forget(tx, { subjectKey: webhookEndpointSubjectKey(existing.id) });
    await tx.delete(webhookEndpoint).where(eq(webhookEndpoint.id, existing.id));

    await emitAudit(tx, ctx, {
      action: "webhook_endpoint.delete",
      entityType: "webhook_endpoint",
      entityId: existing.id,
      before: endpointAuditSnapshot(existing),
    });
  });
}
