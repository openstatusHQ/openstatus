import { db as defaultDb, and, eq, gte, sql } from "@openstatus/db";
import {
  event,
  webhookDelivery,
  webhookEndpoint,
} from "@openstatus/db/src/schema";
import {
  type AttemptResult,
  type DeliveryClassification,
  RESPONSE_BODY_MAX_CHARS,
  activeSecrets,
  buildPayload,
  classifyAttempt,
} from "@openstatus/webhook";

import { type DB, dbOnlyContext, withTransaction } from "../context";
import type { EventRecord, WebhookDelivery } from "../types";
import { systemContext } from "../workspace/system-context";
import { disableEndpointInTx, getEndpointInWorkspace } from "./internal";

// The delivery side, for the `webhook.delivery` handler in apps/workflows:
// it sends, these functions read and write. None takes an actor; an endpoint
// they disable is audited under the system job below.

const SYSTEM_JOB = "webhook-delivery";

export type DeliveryAttempt =
  | {
      status: "ready";
      delivery: WebhookDelivery;
      event: EventRecord;
      endpoint: { id: number; url: string };
      /** The exact body to send and sign: `buildPayload` of the event. */
      body: string;
      /** For `buildHeaders`: the current secret, and the previous one in its grace window. */
      secrets: string[];
    }
  | {
      status: "skip";
      /**
       * `delivery_not_found`: deleted, with its endpoint or by retention.
       * `delivery_settled`: no longer pending (abandoned when its endpoint was
       * disabled). `endpoint_disabled`: still pending; fail it with
       * `markDeliveryFailed`.
       */
      reason: "delivery_not_found" | "delivery_settled" | "endpoint_disabled";
    };

/** Everything one attempt needs, read now, so a retry signs with the current secrets. */
export async function loadDeliveryForAttempt(args: {
  deliveryId: number;
  /** Defaults to the primary client. */
  db?: DB;
  now?: Date;
}): Promise<DeliveryAttempt> {
  const db = args.db ?? defaultDb;
  const row = await db
    .select({ delivery: webhookDelivery, event, endpoint: webhookEndpoint })
    .from(webhookDelivery)
    .innerJoin(event, eq(event.id, webhookDelivery.eventId))
    .innerJoin(
      webhookEndpoint,
      eq(webhookEndpoint.id, webhookDelivery.endpointId),
    )
    .where(eq(webhookDelivery.id, args.deliveryId))
    .get();
  if (!row) return { status: "skip", reason: "delivery_not_found" };
  if (row.delivery.status !== "pending") {
    return { status: "skip", reason: "delivery_settled" };
  }
  if (row.endpoint.status !== "active") {
    return { status: "skip", reason: "endpoint_disabled" };
  }
  return {
    status: "ready",
    delivery: row.delivery,
    event: row.event,
    endpoint: { id: row.endpoint.id, url: row.endpoint.url },
    body: buildPayload(row.event),
    secrets: activeSecrets(row.endpoint, args.now),
  };
}

function truncate(value: string | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  return value.length > RESPONSE_BODY_MAX_CHARS
    ? value.slice(0, RESPONSE_BODY_MAX_CHARS)
    : value;
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message || error.name;
  return String(error);
}

export type RecordedAttempt = {
  /** What the handler does next: `success` settles, `gone` is dead, `retry` throws. */
  classification: DeliveryClassification;
  /** A 410 disabled the endpoint (reason `gone`) in this call. */
  endpointDisabled: boolean;
};

/**
 * Record one attempt on the delivery row: attempts, time, response status,
 * truncated response body and error. 2xx makes it `success`. 410 makes it
 * `failed` and disables the endpoint with reason `gone`, which abandons its
 * other pending deliveries. Anything else leaves it `pending` for the retry.
 * Classified with `classifyAttempt`, which this returns.
 */
// oxlint-disable-next-line openstatus/services-mutation-guards -- the delivery side: no actor, and the delivery row is the log; an endpoint it disables is audited
export async function recordDeliveryAttempt(args: {
  deliveryId: number;
  /** `{ status }` for any HTTP response, `{ error }` for a timeout, network error or blocked URL. */
  result: AttemptResult;
  /** The response body as read, if any; truncated here. */
  responseBody?: string | null;
  /** Defaults to the primary client. */
  db?: DB;
  now?: Date;
}): Promise<RecordedAttempt> {
  const db = args.db ?? defaultDb;
  const now = args.now ?? new Date();
  const classification = classifyAttempt(args.result);
  const responseStatus = "status" in args.result ? args.result.status : null;
  const lastError =
    "error" in args.result
      ? truncate(errorMessage(args.result.error))
      : classification === "success"
        ? null
        : `HTTP ${responseStatus}`;

  return withTransaction(dbOnlyContext(db), async (tx) => {
    const settled = classification !== "retry";
    const updated = await tx
      .update(webhookDelivery)
      .set({
        attempts: sql`${webhookDelivery.attempts} + 1`,
        lastAttemptAt: now,
        responseStatus,
        responseBody: truncate(args.responseBody),
        lastError,
        ...(settled && {
          status: classification === "success" ? "success" : "failed",
          completedAt: now,
        }),
      })
      .where(eq(webhookDelivery.id, args.deliveryId))
      .returning({
        endpointId: webhookDelivery.endpointId,
        workspaceId: webhookDelivery.workspaceId,
      })
      .get();
    if (!updated || classification !== "gone") {
      return { classification, endpointDisabled: false };
    }

    const endpointDisabled = await disableForDelivery(tx, {
      ...updated,
      deliveryId: args.deliveryId,
      reason: "gone",
    });
    return { classification, endpointDisabled };
  });
}

/**
 * The delivery will not be attempted again: the outbox dead-lettered it (the
 * deadline passed), or its endpoint is disabled. Fails it if still pending.
 * When the endpoint is still active and has had no successful delivery since
 * this one was created, it is disabled with reason `failing`.
 */
// oxlint-disable-next-line openstatus/services-mutation-guards -- the delivery side: no actor, and the delivery row is the log; an endpoint it disables is audited
export async function markDeliveryFailed(args: {
  deliveryId: number;
  error: string;
  /** Defaults to the primary client. */
  db?: DB;
  now?: Date;
}): Promise<{ failed: boolean; endpointDisabled: boolean }> {
  const db = args.db ?? defaultDb;
  const now = args.now ?? new Date();

  return withTransaction(dbOnlyContext(db), async (tx) => {
    const failed = await tx
      .update(webhookDelivery)
      .set({
        status: "failed",
        lastError: truncate(args.error),
        completedAt: now,
      })
      .where(
        and(
          eq(webhookDelivery.id, args.deliveryId),
          eq(webhookDelivery.status, "pending"),
        ),
      )
      .returning({
        endpointId: webhookDelivery.endpointId,
        workspaceId: webhookDelivery.workspaceId,
        createdAt: webhookDelivery.createdAt,
      })
      .get();
    if (!failed) return { failed: false, endpointDisabled: false };

    const succeededSince = await tx
      .select({ id: webhookDelivery.id })
      .from(webhookDelivery)
      .where(
        and(
          eq(webhookDelivery.endpointId, failed.endpointId),
          eq(webhookDelivery.status, "success"),
          gte(webhookDelivery.completedAt, failed.createdAt),
        ),
      )
      .limit(1)
      .get();
    if (succeededSince) return { failed: true, endpointDisabled: false };

    const endpointDisabled = await disableForDelivery(tx, {
      endpointId: failed.endpointId,
      workspaceId: failed.workspaceId,
      deliveryId: args.deliveryId,
      reason: "failing",
    });
    return { failed: true, endpointDisabled };
  });
}

async function disableForDelivery(
  tx: DB,
  args: {
    endpointId: number;
    workspaceId: number;
    deliveryId: number;
    reason: "gone" | "failing";
  },
): Promise<boolean> {
  const endpoint = await getEndpointInWorkspace({
    tx,
    id: args.endpointId,
    workspaceId: args.workspaceId,
  });
  if (endpoint.status !== "active") return false;
  const ctx = {
    ...(await systemContext(args.workspaceId, SYSTEM_JOB, { db: tx })),
    db: tx,
  };
  const updated = await disableEndpointInTx(tx, ctx, endpoint, args.reason, {
    deliveryId: args.deliveryId,
  });
  return (
    updated.status === "disabled" && updated.disabledReason === args.reason
  );
}
