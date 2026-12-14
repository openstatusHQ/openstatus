import { eq, sql } from "@openstatus/db";
import { webhookEndpoint } from "@openstatus/db/src/schema";
import {
  MAX_ENDPOINTS_PER_WORKSPACE,
  generateSecret,
} from "@openstatus/webhook";

import { emitAudit } from "../audit";
import { requireScope } from "../auth";
import { type ServiceContext, withTransaction } from "../context";
import { InternalServiceError, LimitExceededError } from "../errors";
import { requireFeature } from "../features";
import type { WebhookEndpoint } from "../types";
import { endpointAuditSnapshot } from "./internal";
import { CreateWebhookEndpointInput } from "./schemas";

/**
 * Register an endpoint for the caller's workspace. Returns the row with its
 * signing secret: the dashboard shows it right away, and `getWebhookEndpoint`
 * reveals it again later.
 *
 * The cap is counted inside the transaction, so two concurrent creates
 * cannot both pass it.
 */
export async function createWebhookEndpoint(args: {
  ctx: ServiceContext;
  input: CreateWebhookEndpointInput;
}): Promise<WebhookEndpoint> {
  const { ctx } = args;
  requireScope(ctx, "notifications:write");
  requireFeature(ctx, "webhook-events");
  const input = CreateWebhookEndpointInput.parse(args.input);

  return withTransaction(ctx, async (tx) => {
    const count = await tx
      .select({ count: sql<number>`count(*)` })
      .from(webhookEndpoint)
      .where(eq(webhookEndpoint.workspaceId, ctx.workspace.id))
      .get();
    const current = count?.count ?? 0;
    if (current >= MAX_ENDPOINTS_PER_WORKSPACE) {
      throw new LimitExceededError(
        "webhook-endpoints",
        MAX_ENDPOINTS_PER_WORKSPACE,
        current,
      );
    }

    const row = await tx
      .insert(webhookEndpoint)
      .values({
        workspaceId: ctx.workspace.id,
        url: input.url,
        description: input.description ?? null,
        eventTypes: input.eventTypes,
        secret: generateSecret(),
      })
      .returning()
      .get();
    if (!row)
      throw new InternalServiceError("Failed to create webhook endpoint");

    await emitAudit(tx, ctx, {
      action: "webhook_endpoint.create",
      entityType: "webhook_endpoint",
      entityId: row.id,
      after: endpointAuditSnapshot(row),
    });

    return row;
  });
}
