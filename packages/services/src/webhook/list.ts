import { asc, eq } from "@openstatus/db";
import { webhookEndpoint } from "@openstatus/db/src/schema";

import { requireScope } from "../auth";
import { type ServiceContext, getReadDb } from "../context";
import { requireFeature } from "../features";
import type { WebhookEndpoint } from "../types";
import {
  type PublicWebhookEndpoint,
  getEndpointInWorkspace,
  toPublicEndpoint,
} from "./internal";
import { ListWebhookEndpointsInput, WebhookEndpointIdInput } from "./schemas";

/** The workspace's endpoints, oldest first, without their secrets. */
export async function listWebhookEndpoints(args: {
  ctx: ServiceContext;
  input?: ListWebhookEndpointsInput;
}): Promise<PublicWebhookEndpoint[]> {
  const { ctx } = args;
  requireScope(ctx, "notifications:read");
  requireFeature(ctx, "webhook-events");
  ListWebhookEndpointsInput.parse(args.input ?? {});
  const db = getReadDb(ctx);

  const rows = await db
    .select()
    .from(webhookEndpoint)
    .where(eq(webhookEndpoint.workspaceId, ctx.workspace.id))
    .orderBy(asc(webhookEndpoint.id))
    .all();
  return rows.map(toPublicEndpoint);
}

/** One endpoint with its secrets, for the dashboard's reveal. */
// oxlint-disable-next-line openstatus/services-verbs-require-scope -- returns the signing secret, a credential: reading it takes the write scope that can rotate it
export async function getWebhookEndpoint(args: {
  ctx: ServiceContext;
  input: WebhookEndpointIdInput;
}): Promise<WebhookEndpoint> {
  const { ctx } = args;
  requireScope(ctx, "notifications:write");
  requireFeature(ctx, "webhook-events");
  const input = WebhookEndpointIdInput.parse(args.input);
  return getEndpointInWorkspace({
    tx: getReadDb(ctx),
    id: input.id,
    workspaceId: ctx.workspace.id,
  });
}
