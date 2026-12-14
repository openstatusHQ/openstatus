import {
  db as defaultDb,
  and,
  asc,
  eq,
  gte,
  inArray,
  lt,
  ne,
  notExists,
  sql,
} from "@openstatus/db";
import {
  event,
  outbox,
  webhookDelivery,
  webhookEndpoint,
} from "@openstatus/db/src/schema";
import {
  type AttemptResult,
  DELIVERY_DEADLINE_SECONDS,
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

/**
 * An endpoint a delivery disabled, with what the workspace is told about it:
 * the host, never the full URL.
 */
export type DisabledWebhookEndpoint = {
  id: number;
  workspaceId: number;
  host: string;
  description: string | null;
  reason: "gone" | "failing";
  disabledAt: Date;
};

export type RecordedAttempt = {
  /** What the handler does next: `success` settles, `gone` is dead, `retry` throws. */
  classification: DeliveryClassification;
  /** Set when a 410 disabled the endpoint (reason `gone`) in this call. */
  disabledEndpoint: DisabledWebhookEndpoint | null;
};

/**
 * Record one attempt on the delivery row: attempts, time, response status,
 * truncated response body and error. 2xx makes it `success`. 410 makes it
 * `failed` and disables the endpoint with reason `gone`, which abandons its
 * other pending deliveries. Anything else leaves it `pending` for the retry.
 * Only a pending row takes a failed attempt; a 2xx also settles a row already
 * failed (its endpoint was disabled mid-send), since the receiver got it.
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
      .where(
        and(
          eq(webhookDelivery.id, args.deliveryId),
          classification === "success"
            ? ne(webhookDelivery.status, "success")
            : eq(webhookDelivery.status, "pending"),
        ),
      )
      .returning({
        endpointId: webhookDelivery.endpointId,
        workspaceId: webhookDelivery.workspaceId,
      })
      .get();
    if (!updated || classification !== "gone") {
      return { classification, disabledEndpoint: null };
    }

    const disabledEndpoint = await disableForDelivery(tx, {
      ...updated,
      deliveryId: args.deliveryId,
      reason: "gone",
    });
    return { classification, disabledEndpoint };
  });
}

/** What a delivery that died unsent shows: nothing reached the endpoint. */
export const EXPIRED_UNSENT_ERROR = "Expired before it could be sent";

// An attempted delivery keeps its last attempt's error; the outbox's own final
// error can be ours (a busy database, a shutdown), not the endpoint's.
const expiredLastError = sql<string>`CASE WHEN ${webhookDelivery.attempts} = 0 THEN ${EXPIRED_UNSENT_ERROR} ELSE ${webhookDelivery.lastError} END`;

export type FailedDelivery = {
  /** False when it was no longer pending: nothing changed. */
  failed: boolean;
  /** Set when this call disabled its endpoint (reason `failing`). */
  disabledEndpoint: DisabledWebhookEndpoint | null;
};

/**
 * The delivery will not be attempted again; fails it if still pending.
 * `expired`: the outbox dead-lettered it. If at least one attempt was sent
 * and the endpoint has had no successful delivery since this one was
 * created, the endpoint is disabled with reason `failing`. A delivery that
 * never got as far as sending blames no endpoint.
 * `endpoint_disabled`: its endpoint was disabled before the attempt.
 */
// oxlint-disable-next-line openstatus/services-mutation-guards -- the delivery side: no actor, and the delivery row is the log; an endpoint it disables is audited
export async function markDeliveryFailed(args: {
  deliveryId: number;
  reason: "expired" | "endpoint_disabled";
  /** Defaults to the primary client. */
  db?: DB;
  now?: Date;
}): Promise<FailedDelivery> {
  const db = args.db ?? defaultDb;
  const now = args.now ?? new Date();

  return withTransaction(dbOnlyContext(db), async (tx) => {
    const failed = await tx
      .update(webhookDelivery)
      .set({
        status: "failed",
        lastError:
          args.reason === "expired" ? expiredLastError : "Endpoint disabled",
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
        attempts: webhookDelivery.attempts,
      })
      .get();
    if (!failed) return { failed: false, disabledEndpoint: null };
    if (args.reason !== "expired" || failed.attempts === 0) {
      return { failed: true, disabledEndpoint: null };
    }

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
    if (succeededSince) return { failed: true, disabledEndpoint: null };

    const disabledEndpoint = await disableForDelivery(tx, {
      endpointId: failed.endpointId,
      workspaceId: failed.workspaceId,
      deliveryId: args.deliveryId,
      reason: "failing",
    });
    return { failed: true, disabledEndpoint };
  });
}

/**
 * Past the deadline the outbox's sweep retires a row within minutes (its own
 * grace is 5 min plus a lease); an hour leaves room for missed sweeps.
 */
export const STALE_DELIVERY_GRACE_SECONDS = 60 * 60;

/**
 * Settles what a dead letter can leave behind: the outbox moves the row first
 * and fails the delivery after, best-effort. Fails every delivery still
 * `pending` past the deadline and grace whose outbox row is no longer pending,
 * as `markDeliveryFailed` would on expiry, but disables no endpoint and tells
 * no one: by now it is unknown why the hook did not run.
 */
// oxlint-disable-next-line openstatus/services-mutation-guards -- scheduled reconciliation across workspaces: no actor, and the delivery row is the log
export async function failStaleDeliveries(
  args: {
    /** Defaults to the primary client. */
    db?: DB;
    now?: Date;
    batchSize?: number;
  } = {},
): Promise<{ failed: number }> {
  const db = args.db ?? defaultDb;
  const now = args.now ?? new Date();
  const batchSize = args.batchSize ?? 500;
  if (!Number.isInteger(batchSize) || batchSize < 1) {
    throw new Error(`batchSize must be a positive integer, got ${batchSize}`);
  }
  const cutoff = new Date(
    now.getTime() -
      (DELIVERY_DEADLINE_SECONDS + STALE_DELIVERY_GRACE_SECONDS) * 1000,
  );
  // A replay or test send is enqueued with its row, so `created_at` is when
  // its outbox deadline started; a row the outbox still holds is never stale.
  const stale = and(
    eq(webhookDelivery.status, "pending"),
    lt(webhookDelivery.createdAt, cutoff),
    notExists(
      db
        .select({ id: outbox.id })
        .from(outbox)
        .where(
          and(
            // the format of `webhookDeliveryDedupKey`
            eq(
              outbox.dedupKey,
              sql`'webhook_delivery:' || ${webhookDelivery.id}`,
            ),
            eq(outbox.deliveryStatus, "pending"),
          ),
        ),
    ),
  );

  let failed = 0;
  for (;;) {
    const batch = await db
      .select({ id: webhookDelivery.id })
      .from(webhookDelivery)
      .where(stale)
      .orderBy(asc(webhookDelivery.id))
      .limit(batchSize)
      .all();
    if (batch.length === 0) break;

    const updated = await db
      .update(webhookDelivery)
      .set({ status: "failed", lastError: expiredLastError, completedAt: now })
      .where(
        and(
          inArray(
            webhookDelivery.id,
            batch.map((row) => row.id),
          ),
          stale,
        ),
      )
      .returning({ id: webhookDelivery.id });
    failed += updated.length;
    if (batch.length < batchSize) break;
  }
  return { failed };
}

function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return "";
  }
}

async function disableForDelivery(
  tx: DB,
  args: {
    endpointId: number;
    workspaceId: number;
    deliveryId: number;
    reason: "gone" | "failing";
  },
): Promise<DisabledWebhookEndpoint | null> {
  const endpoint = await getEndpointInWorkspace({
    tx,
    id: args.endpointId,
    workspaceId: args.workspaceId,
  });
  if (endpoint.status !== "active") return null;
  const ctx = {
    ...(await systemContext(args.workspaceId, SYSTEM_JOB, { db: tx })),
    db: tx,
  };
  const updated = await disableEndpointInTx(tx, ctx, endpoint, args.reason, {
    deliveryId: args.deliveryId,
  });
  if (updated.status !== "disabled" || updated.disabledReason !== args.reason) {
    return null;
  }
  return {
    id: updated.id,
    workspaceId: updated.workspaceId,
    host: hostOf(updated.url),
    description: updated.description,
    reason: args.reason,
    disabledAt: updated.disabledAt ?? new Date(),
  };
}
