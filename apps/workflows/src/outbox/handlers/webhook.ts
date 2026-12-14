import { getLogger } from "@logtape/logtape";
import { EmailClient } from "@openstatus/emails";
import type { DeadEntry, Handler, Outbox } from "@openstatus/outbox";
import { NotFoundError } from "@openstatus/services";
import { listMembers } from "@openstatus/services/member";
import {
  type DeliveryAttempt,
  type RecordedAttempt,
  type WebhookDeliveryPayload,
  type WebhookFanoutPayload,
  type WebhookFanoutResult,
  fanoutEvent,
  getWebhookDelivery,
  getWebhookEndpoint,
  loadDeliveryForAttempt,
  markDeliveryFailed,
  recordDeliveryAttempt,
  webhookDelivery,
  webhookFanout,
} from "@openstatus/services/webhook";
import { systemContext } from "@openstatus/services/workspace";
import { safeFetch } from "@openstatus/utils";
import {
  type AttemptResult,
  DELIVERY_TIMEOUT_MS,
  RESPONSE_BODY_MAX_CHARS,
  buildHeaders,
} from "@openstatus/webhook";
import * as Sentry from "@sentry/node";

import { env } from "../../env";

const logger = getLogger(["workflow", "outbox", "webhook"]);

export const emailClient = new EmailClient({ apiKey: env().RESEND_API_KEY });

/** What one POST came back with; `body` is cut at `RESPONSE_BODY_MAX_CHARS`. */
export type PostResult = { status: number; body: string | null };

/** Why an endpoint was disabled by a delivery, not by a member. */
type DisabledReason = "gone" | "failing";

/**
 * What the handlers call out to. The defaults go to the database, the
 * customer's endpoint and Resend; tests pass fakes.
 */
export type WebhookHandlerDeps = {
  fanout: (args: { eventId: number }) => Promise<WebhookFanoutResult>;
  load: (args: { deliveryId: number }) => Promise<DeliveryAttempt>;
  record: (args: {
    deliveryId: number;
    result: AttemptResult;
    responseBody?: string | null;
  }) => Promise<RecordedAttempt>;
  markFailed: (args: {
    deliveryId: number;
    error: string;
  }) => Promise<{ failed: boolean; endpointDisabled: boolean }>;
  /** Rejects on a timeout, network error or blocked URL. */
  post: (args: {
    url: string;
    headers: Record<string, string>;
    body: string;
    signal: AbortSignal;
  }) => Promise<PostResult>;
  /** Tells the workspace's members; never rejects. */
  notifyDisabled: (args: {
    workspaceId: number;
    deliveryId: number;
    reason: DisabledReason;
  }) => Promise<void>;
  reportDead: (entries: DeadEntry<unknown>[]) => void;
};

/**
 * Up to `max` characters of the body, read until then and no further, so an
 * endpoint that streams a large response is not buffered. A body that fails
 * mid-read keeps what arrived.
 */
export async function readBodyPrefix(
  response: Response,
  max: number = RESPONSE_BODY_MAX_CHARS,
): Promise<string | null> {
  if (!response.body) return null;
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let text = "";
  try {
    while (text.length < max) {
      const { done, value } = await reader.read();
      if (done) {
        text += decoder.decode();
        break;
      }
      text += decoder.decode(value, { stream: true });
    }
  } catch {
    // aborted or reset mid-body: the status still stands
  } finally {
    await reader.cancel().catch(() => undefined);
  }
  return text.length === 0 ? null : text.slice(0, max);
}

function errorCode(error: unknown): string | undefined {
  const cause = error instanceof Error ? error.cause : undefined;
  if (cause && typeof cause === "object" && "code" in cause) {
    return typeof cause.code === "string" ? cause.code : undefined;
  }
  return undefined;
}

/**
 * One POST of the exact body, no retry: the outbox row is the retry. The
 * timeout covers the response body too. Only 307/308 to the same host are
 * followed (`safeFetch`); any other 3xx is a status like the rest. The error
 * it rejects with is stored on the delivery, so it never contains the URL.
 */
export async function postWebhookEvent(opts: {
  url: string;
  headers: Record<string, string>;
  body: string;
  timeoutMs: number;
  signal?: AbortSignal;
  /** `safeFetch` outside tests: a test server listens on a blocked address. */
  fetch?: typeof safeFetch;
}): Promise<PostResult> {
  const timeout = AbortSignal.timeout(opts.timeoutMs);
  const signal = opts.signal
    ? AbortSignal.any([opts.signal, timeout])
    : timeout;
  const send = opts.fetch ?? safeFetch;
  let response: Response;
  try {
    response = await send(opts.url, {
      method: "POST",
      headers: opts.headers,
      body: opts.body,
      signal,
    });
  } catch (error) {
    if (timeout.aborted) {
      throw new Error(`Timed out after ${opts.timeoutMs}ms`);
    }
    // undici's "fetch failed"; the cause says why without the address
    if (error instanceof TypeError) {
      const code = errorCode(error);
      throw new Error(code ? `Request failed (${code})` : "Request failed");
    }
    // a blocked or invalid URL, or the outbox stopping
    throw error instanceof Error ? error : new Error(String(error));
  }
  return { status: response.status, body: await readBodyPrefix(response) };
}

/**
 * Tells every member of the workspace that a delivery disabled one of its
 * endpoints. Best-effort: the endpoint is already disabled, so a failure here
 * is logged and reported, never retried.
 */
export async function notifyEndpointDisabled(args: {
  workspaceId: number;
  deliveryId: number;
  reason: DisabledReason;
}): Promise<void> {
  try {
    // A deleted workspace has no one to tell.
    const ctx = await systemContext(args.workspaceId, "webhook-delivery").catch(
      (error) => {
        if (error instanceof NotFoundError) return null;
        throw error;
      },
    );
    if (!ctx) return;

    const { delivery } = await getWebhookDelivery({
      ctx,
      input: { id: args.deliveryId },
    });
    const endpoint = await getWebhookEndpoint({
      ctx,
      input: { id: delivery.endpointId },
    });
    if (
      endpoint.status !== "disabled" ||
      endpoint.disabledReason !== args.reason
    ) {
      return;
    }

    const members = await listMembers({ ctx });
    const to = members
      .map((m) => m.user.email)
      .filter((email): email is string => !!email && email.trim() !== "");
    if (to.length === 0) return;

    await emailClient.sendWebhookEndpointDisabled({
      to,
      endpointHost: new URL(endpoint.url).host,
      description: endpoint.description,
      reason: args.reason,
      disabledAt: endpoint.disabledAt ?? new Date(),
    });
  } catch (error) {
    logger.error("Failed to notify of a disabled webhook endpoint", {
      workspace_id: args.workspaceId,
      delivery_id: args.deliveryId,
      reason: args.reason,
      error_message: error instanceof Error ? error.message : String(error),
    });
    Sentry.captureException(error);
  }
}

/**
 * The fan-out's dead letters: one Sentry event per workspace per call. Ids
 * only. A dead fan-out is an event no endpoint will ever receive.
 */
export function reportFanoutDeadToSentry(entries: DeadEntry<unknown>[]): void {
  const groups = new Map<number | null, DeadEntry<unknown>[]>();
  for (const entry of entries) {
    const { row, error } = entry;
    logger.error("Webhook event fan-out dead-lettered", {
      outbox_id: row.id,
      kind: row.kind,
      subject_key: row.subjectKey,
      workspace_id: row.workspaceId,
      attempts: row.attempts,
      error_message: error,
    });
    const group = groups.get(row.workspaceId) ?? [];
    group.push(entry);
    groups.set(row.workspaceId, group);
  }
  for (const [workspaceId, dead] of groups) {
    const sample = dead.slice(0, 5);
    Sentry.captureException(
      new Error(`Webhook event fan-out dead-lettered: ${webhookFanout.kind}`),
      {
        tags: {
          kind: webhookFanout.kind,
          workspace_id: workspaceId === null ? "none" : String(workspaceId),
        },
        extra: {
          count: dead.length,
          sample_outbox_ids: sample.map(({ row }) => row.id),
          sample_final_errors: sample.map(({ error }) => error),
        },
      },
    );
  }
}

export const defaultWebhookHandlerDeps: WebhookHandlerDeps = {
  fanout: fanoutEvent,
  load: loadDeliveryForAttempt,
  record: recordDeliveryAttempt,
  markFailed: markDeliveryFailed,
  post: (args) =>
    postWebhookEvent({ ...args, timeoutMs: DELIVERY_TIMEOUT_MS }),
  notifyDisabled: notifyEndpointDisabled,
  reportDead: reportFanoutDeadToSentry,
};

/**
 * The delivery's own timeout plus the reads and writes around it (load,
 * record, and on a 410 the notice), so the engine never abandons an attempt
 * whose request is still within its budget.
 */
export const DELIVERY_HANDLER_TIMEOUT_MS = DELIVERY_TIMEOUT_MS + 15_000;

/** Dead deliveries failed at once; a sweep can retire many. */
const DEAD_CONCURRENCY = 5;

/** The instance the handlers attach to; the fan-out wakes the lane it writes to. */
export type WebhookOutbox = Pick<Outbox, "handle"> & {
  wake: (lane: "webhooks") => void;
};

export function createWebhookHandlers(
  outbox: Pick<WebhookOutbox, "wake">,
  deps: WebhookHandlerDeps = defaultWebhookHandlerDeps,
) {
  async function notifyIfDisabled(
    endpointDisabled: boolean,
    args: { workspaceId: number | null; deliveryId: number },
    reason: DisabledReason,
  ): Promise<void> {
    if (!endpointDisabled || args.workspaceId === null) return;
    logger.warn("Webhook endpoint disabled by its deliveries", {
      workspace_id: args.workspaceId,
      delivery_id: args.deliveryId,
      reason,
    });
    await deps.notifyDisabled({
      workspaceId: args.workspaceId,
      deliveryId: args.deliveryId,
      reason,
    });
  }

  const fanout: Handler<WebhookFanoutPayload> = {
    async deliver(row) {
      const result = await deps.fanout({ eventId: row.payload.eventId });
      if (result.status === "gone") {
        return { status: "skipped", reason: result.reason };
      }
      // The lane polls, but waking it starts the deliveries now. Every time,
      // not only when this run wrote rows: a re-run finds them already there.
      outbox.wake("webhooks");
      return { status: "delivered" };
    },
    onDead: (entries) => deps.reportDead(entries),
  };

  const delivery: Handler<WebhookDeliveryPayload> = {
    timeoutMs: DELIVERY_HANDLER_TIMEOUT_MS,
    async deliver(row, _deps, ctx) {
      const { deliveryId } = row.payload;
      const attempt = await deps.load({ deliveryId });
      if (attempt.status === "skip") {
        if (attempt.reason === "endpoint_disabled") {
          await deps.markFailed({ deliveryId, error: "Endpoint disabled" });
        }
        return { status: "skipped", reason: attempt.reason };
      }

      const headers = await buildHeaders({
        deliveryId,
        body: attempt.body,
        secrets: attempt.secrets,
      });
      let response: PostResult;
      try {
        response = await deps.post({
          url: attempt.endpoint.url,
          headers,
          body: attempt.body,
          signal: ctx.signal,
        });
      } catch (error) {
        await deps.record({ deliveryId, result: { error } });
        throw error instanceof Error ? error : new Error(String(error));
      }

      const recorded = await deps.record({
        deliveryId,
        result: { status: response.status },
        responseBody: response.body,
      });
      await notifyIfDisabled(
        recorded.endpointDisabled,
        { workspaceId: attempt.delivery.workspaceId, deliveryId },
        "gone",
      );
      switch (recorded.classification) {
        case "success":
          return { status: "delivered" };
        case "gone":
          return { status: "dead", error: `HTTP ${response.status}` };
        case "retry":
          throw new Error(`HTTP ${response.status}`);
      }
    },
    // The deadline passed: the delivery fails, and the endpoint with it if
    // nothing has reached it since. Expected when a customer's endpoint is
    // down for a day, so logged, not reported; failing to record it is.
    async onDead(entries) {
      async function fail({ row, payload, error }: (typeof entries)[number]) {
        logger.warn("Webhook delivery dead-lettered", {
          outbox_id: row.id,
          subject_key: row.subjectKey,
          workspace_id: row.workspaceId,
          attempts: row.attempts,
          error_message: error,
        });
        if (!payload) return;
        try {
          const result = await deps.markFailed({
            deliveryId: payload.deliveryId,
            error,
          });
          await notifyIfDisabled(
            result.endpointDisabled,
            { workspaceId: row.workspaceId, deliveryId: payload.deliveryId },
            "failing",
          );
        } catch (failure) {
          logger.error("Failed to mark a dead webhook delivery failed", {
            outbox_id: row.id,
            workspace_id: row.workspaceId,
            delivery_id: payload.deliveryId,
            error_message:
              failure instanceof Error ? failure.message : String(failure),
          });
          Sentry.captureException(failure);
        }
      }
      for (let i = 0; i < entries.length; i += DEAD_CONCURRENCY) {
        await Promise.all(entries.slice(i, i + DEAD_CONCURRENCY).map(fail));
      }
    },
  };

  return { fanout, delivery };
}

/**
 * Attaches the delivery side of webhook events: the fan-out of each event and
 * the signed POST of each delivery it writes.
 */
export function attachWebhookHandlers(
  outbox: WebhookOutbox,
  deps: WebhookHandlerDeps = defaultWebhookHandlerDeps,
): void {
  const handlers = createWebhookHandlers(outbox, deps);
  outbox.handle(webhookFanout, handlers.fanout);
  outbox.handle(webhookDelivery, handlers.delivery);
}
