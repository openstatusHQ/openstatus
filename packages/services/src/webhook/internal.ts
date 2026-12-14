import { and, eq } from "@openstatus/db";
import {
  type WebhookEndpointDisabledReason,
  webhookDelivery,
  webhookEndpoint,
} from "@openstatus/db/src/schema";
import { cancel, enqueue } from "@openstatus/outbox";

import { emitAudit } from "../audit";
import type { DB, ServiceContext } from "../context";
import { NotFoundError } from "../errors";
import type { WebhookDelivery, WebhookEndpoint } from "../types";
import {
  webhookDelivery as webhookDeliveryKind,
  webhookDeliveryDedupKey,
  webhookEndpointSubjectKey,
} from "./kinds";

/** An endpoint without its secrets, as lists return it. */
export type PublicWebhookEndpoint = Omit<
  WebhookEndpoint,
  "secret" | "previousSecret"
>;

export function toPublicEndpoint(row: WebhookEndpoint): PublicWebhookEndpoint {
  const { secret: _secret, previousSecret: _previous, ...rest } = row;
  return rest;
}

/**
 * The audit snapshot: every column the reader needs. `emitAudit` redacts the
 * URL and both secrets, after diffing, so a rotation still lands in
 * `changed_fields`.
 */
export function endpointAuditSnapshot(
  row: WebhookEndpoint,
): Record<string, unknown> {
  return {
    id: row.id,
    url: row.url,
    description: row.description,
    eventTypes: row.eventTypes,
    secret: row.secret,
    previousSecret: row.previousSecret,
    previousSecretExpiresAt: row.previousSecretExpiresAt,
    status: row.status,
    disabledReason: row.disabledReason,
    disabledAt: row.disabledAt,
  };
}

export async function getEndpointInWorkspace(args: {
  tx: DB;
  id: number;
  workspaceId: number;
}): Promise<WebhookEndpoint> {
  const row = await args.tx
    .select()
    .from(webhookEndpoint)
    .where(
      and(
        eq(webhookEndpoint.id, args.id),
        eq(webhookEndpoint.workspaceId, args.workspaceId),
      ),
    )
    .get();
  if (!row) throw new NotFoundError("webhook_endpoint", args.id);
  return row;
}

/**
 * No attempt will run for the endpoint's pending deliveries: their outbox rows
 * are canceled and the deliveries fail. A send already in flight that succeeds
 * still records its success; one that fails leaves this failure as it is.
 */
export async function abandonPendingDeliveries(
  tx: DB,
  endpointId: number,
  reason: WebhookEndpointDisabledReason,
): Promise<void> {
  await cancel(tx, { subjectKey: webhookEndpointSubjectKey(endpointId) });
  await tx
    .update(webhookDelivery)
    .set({
      status: "failed",
      lastError: `Endpoint disabled (${reason})`,
      completedAt: new Date(),
    })
    .where(
      and(
        eq(webhookDelivery.endpointId, endpointId),
        eq(webhookDelivery.status, "pending"),
      ),
    );
}

/**
 * Disables the endpoint and abandons its pending deliveries, inside the
 * caller's transaction. Already disabled: nothing changes and the current row
 * is returned, so the first reason sticks.
 */
export async function disableEndpointInTx(
  tx: DB,
  ctx: ServiceContext,
  existing: WebhookEndpoint,
  reason: WebhookEndpointDisabledReason,
  metadata?: Record<string, unknown>,
): Promise<WebhookEndpoint> {
  if (existing.status === "disabled") return existing;
  const now = new Date();
  const updated = await tx
    .update(webhookEndpoint)
    .set({
      status: "disabled",
      disabledReason: reason,
      disabledAt: now,
      updatedAt: now,
    })
    .where(
      and(
        eq(webhookEndpoint.id, existing.id),
        eq(webhookEndpoint.status, "active"),
      ),
    )
    .returning()
    .get();
  // disabled concurrently: that reason stands
  if (!updated) {
    return getEndpointInWorkspace({
      tx,
      id: existing.id,
      workspaceId: existing.workspaceId,
    });
  }
  await abandonPendingDeliveries(tx, existing.id, reason);
  await emitAudit(tx, ctx, {
    action: "webhook_endpoint.update",
    entityType: "webhook_endpoint",
    entityId: updated.id,
    before: endpointAuditSnapshot(existing),
    after: endpointAuditSnapshot(updated),
    ...(metadata ? { metadata } : {}),
  });
  return updated;
}

/**
 * Enqueues the attempt of each delivery, on the caller's transaction: the
 * delivery row and its outbox row commit together.
 */
export async function enqueueDeliveries(
  tx: DB,
  deliveries: readonly {
    id: number;
    endpointId: number;
    workspaceId: number;
  }[],
): Promise<void> {
  if (deliveries.length === 0) return;
  await enqueue(
    tx,
    webhookDeliveryKind,
    deliveries.map((delivery) => ({
      dedupKey: webhookDeliveryDedupKey(delivery.id),
      subjectKey: webhookEndpointSubjectKey(delivery.endpointId),
      workspaceId: delivery.workspaceId,
      payload: { deliveryId: delivery.id },
    })),
  );
}

/** The audit snapshot of a delivery a user created: a replay or a test send. */
export function deliveryAuditSnapshot(
  row: WebhookDelivery,
): Record<string, unknown> {
  return {
    id: row.id,
    eventId: row.eventId,
    endpointId: row.endpointId,
    trigger: row.trigger,
    status: row.status,
  };
}
