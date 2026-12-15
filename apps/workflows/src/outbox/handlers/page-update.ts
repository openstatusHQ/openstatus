import { createHash } from "node:crypto";

import { getLogger } from "@logtape/logtape";
import type {
  ClaimedRow,
  DeadEntry,
  DeliveryContext,
  DeliveryOutcome,
  Handler,
  Outbox,
} from "@openstatus/outbox";
import {
  type PageUpdate,
  type PageUpdateBatchResult,
  type PageUpdateDeliveries,
  type PageUpdateDeliveryPayload,
  type PageUpdateFanoutPayload,
  type SlackDeliveryResult,
  type Subscription,
  WebhookSendError,
  deliverSlackPageUpdate,
  fanOutPageUpdate,
  isRetryableWebhookError,
  loadPageUpdateDeliveries,
  pageUpdateEmail,
  pageUpdateEmailFingerprint,
  pageUpdateFanout,
  pageUpdateSlack,
  pageUpdateWebhook,
  resolvePageUpdateDelivery,
  sendEmailBatchDelivery,
  sendWebhookDelivery,
} from "@openstatus/services/page-update";
import * as Sentry from "@sentry/node";

const logger = getLogger(["workflow", "outbox", "page-update"]);

type DeliveryRow = ClaimedRow<PageUpdateDeliveryPayload>;

/**
 * What the handlers call out to. The defaults go to the database, Resend,
 * webhook endpoints and Slack; tests pass fakes.
 */
export type PageUpdateHandlerDeps = {
  fanOut: typeof fanOutPageUpdate;
  load: (
    rows: DeliveryRow[],
    ctx: DeliveryContext,
  ) => Promise<PageUpdateDeliveries>;
  sendEmailBatch: (args: {
    subscriptions: Subscription[];
    pageUpdate: PageUpdate;
    idempotencyKey: string;
    signal?: AbortSignal;
  }) => Promise<PageUpdateBatchResult>;
  /** Rejects with `WebhookSendError`. */
  sendWebhook: (args: {
    subscription: Subscription;
    pageUpdate: PageUpdate;
    idempotencyKey: string;
    signal?: AbortSignal;
  }) => Promise<void>;
  sendSlack: (
    subscription: Subscription,
    pageUpdate: PageUpdate,
  ) => Promise<SlackDeliveryResult>;
  reportDead: (entries: DeadEntry<unknown>[]) => void;
};

/** Row ids an `onDead` event carries as a sample; the log line has every one. */
const DEAD_SAMPLE_SIZE = 5;

/**
 * One Sentry event per kind and workspace per call: a sweep after an outage can
 * retire thousands of rows at once. Ids only, never addresses.
 */
export function reportDeadToSentry(entries: DeadEntry<unknown>[]): void {
  const groups = new Map<
    string,
    { kind: string; workspaceId: number | null; entries: DeadEntry<unknown>[] }
  >();
  for (const entry of entries) {
    const { row, error } = entry;
    logger.error("Subscriber notification dead-lettered", {
      outbox_id: row.id,
      kind: row.kind,
      subject_key: row.subjectKey,
      workspace_id: row.workspaceId,
      attempts: row.attempts,
      error_message: error,
    });
    const key = `${row.kind}|${row.workspaceId}`;
    const group = groups.get(key) ?? {
      kind: row.kind,
      workspaceId: row.workspaceId,
      entries: [],
    };
    group.entries.push(entry);
    groups.set(key, group);
  }

  for (const { kind, workspaceId, entries: dead } of groups.values()) {
    const sample = dead.slice(0, DEAD_SAMPLE_SIZE);
    Sentry.captureException(
      new Error(`Subscriber notification dead-lettered: ${kind}`),
      {
        tags: {
          kind,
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

export const defaultPageUpdateHandlerDeps: PageUpdateHandlerDeps = {
  fanOut: fanOutPageUpdate,
  load: (rows) => loadPageUpdateDeliveries({ rows }),
  sendEmailBatch: sendEmailBatchDelivery,
  sendWebhook: sendWebhookDelivery,
  sendSlack: deliverSlackPageUpdate,
  reportDead: reportDeadToSentry,
};

/** The lanes the fan-out writes delivery rows to, and wakes when it completes. */
const DELIVERY_LANES = ["subscribers", "hooks"] as const;
type DeliveryLane = (typeof DELIVERY_LANES)[number];

/** The instance the handlers attach to; the fan-out wakes the delivery lanes. */
export type PageUpdateOutbox = Pick<Outbox, "handle"> & {
  wake: (lane: DeliveryLane) => void;
};

/**
 * Resend calls in flight at once within one email claim, one per update. The
 * whole claim runs inside one `deliverBatch` timeout, which the lease covers.
 */
const EMAIL_SEND_CONCURRENCY = 2;

/** The email `deliverBatch` timeout; past it the engine retries the whole claim. */
const EMAIL_TIMEOUT_MS = 15_000;
/** No Resend call starts later than this into the claim. */
const EMAIL_START_CUTOFF_MS = EMAIL_TIMEOUT_MS - 2_000;
/**
 * The claim returns by this, whatever is still in flight, so the engine's
 * timeout never discards the groups the provider already accepted.
 */
const EMAIL_RETURN_CUTOFF_MS = EMAIL_TIMEOUT_MS - 250;

/**
 * Stable across retries of the same rows and content, so Resend dedupes them for
 * 24 hours; an edit changes the fingerprint and so the key. A claim that groups
 * the rows differently gets a new key and sends again: at-least-once.
 */
export function emailBatchIdempotencyKey(
  rowIds: number[],
  payloadFingerprint: string,
): string {
  const sorted = [...rowIds].sort((a, b) => a - b).join(",");
  const digest = createHash("sha256")
    .update(`${sorted}|${payloadFingerprint}`)
    .digest("hex");
  return `page-update-email:${digest.slice(0, 40)}`;
}

/**
 * Nothing starts once `stopStarting` aborts; resolves when every started item
 * settles or `returnBy` resolves. An unfinished or rejected item is `undefined`.
 */
async function mapLimitUntil<T, R>(
  items: T[],
  limit: number,
  fn: (item: T) => Promise<R>,
  stopStarting: AbortSignal,
  returnBy: Promise<void>,
): Promise<(R | undefined)[]> {
  const results: (R | undefined)[] = [];
  let next = 0;
  async function worker(): Promise<void> {
    while (next < items.length && !stopStarting.aborted) {
      const index = next++;
      try {
        results[index] = await fn(items[index] as T);
      } catch (error) {
        // left undefined: these rows retry
        logger.warn("Subscriber email batch threw; rows will retry", {
          error_message: error instanceof Error ? error.message : String(error),
        });
      }
    }
  }
  const workers = Math.max(1, Math.min(limit, items.length));
  await Promise.race([
    Promise.all(Array.from({ length: workers }, () => worker())),
    returnBy,
  ]);
  return [...results];
}

/** The error text a webhook failure is stored with: status or cause, never the URL. */
function webhookError(error: unknown): string {
  if (error instanceof WebhookSendError) {
    return error.httpStatus === undefined
      ? `webhook: ${error.message}`
      : `webhook: HTTP ${error.httpStatus}`;
  }
  return "webhook: delivery failed";
}

type Ready = Extract<
  ReturnType<typeof resolvePageUpdateDelivery>,
  { status: "ready" }
>;

/**
 * The row's update and subscriber, or the `skipped` it settles with: the
 * update or subscriber is gone, the subscriber left, or it is not on this
 * channel any more.
 */
function resolveRow(
  deps: PageUpdateDeliveries,
  row: DeliveryRow,
  channel: Subscription["channelType"],
): Ready | DeliveryOutcome {
  const resolved = resolvePageUpdateDelivery(deps, row);
  if (resolved.status === "skip") {
    return { status: "skipped", reason: resolved.reason };
  }
  if (resolved.subscription.channelType !== channel) {
    return { status: "skipped", reason: "channel_changed" };
  }
  return resolved;
}

function isReady(value: Ready | DeliveryOutcome): value is Ready {
  return value.status === "ready";
}

export function createPageUpdateHandlers(
  outbox: Pick<PageUpdateOutbox, "wake">,
  deps: PageUpdateHandlerDeps = defaultPageUpdateHandlerDeps,
) {
  const onDead = (entries: DeadEntry<unknown>[]) => deps.reportDead(entries);

  const fanout: Handler<PageUpdateFanoutPayload> = {
    // Slices of 1,000 subscribers each; a timeout aborts between slices and
    // the retry skips the slices already written.
    timeoutMs: 30_000,
    async deliver(row, _deps, ctx) {
      const result = await deps.fanOut({
        type: row.payload.type,
        updateId: row.payload.updateId,
        subjectKey: row.subjectKey,
        signal: ctx.signal,
      });
      if (result.status === "gone") {
        return { status: "skipped", reason: result.reason };
      }
      // Neither delivery lane polls. Wake both, not only the lanes that got
      // new rows: after a retry the rows of slices written by the earlier
      // attempt are still waiting.
      for (const lane of DELIVERY_LANES) outbox.wake(lane);
      return { status: "delivered" };
    },
    // slices written before the failure still have rows to send
    onDead(entries) {
      for (const lane of DELIVERY_LANES) outbox.wake(lane);
      return onDead(entries);
    },
  };

  const email: Handler<PageUpdateDeliveryPayload, PageUpdateDeliveries> = {
    timeoutMs: EMAIL_TIMEOUT_MS,
    load: deps.load,
    async deliverBatch(rows, loaded, ctx) {
      const outcomes = new Map<number, DeliveryOutcome>();
      const groups = new Map<
        string,
        {
          pageUpdate: PageUpdate;
          items: { row: DeliveryRow; sub: Subscription }[];
        }
      >();

      for (const row of rows) {
        const resolved = resolveRow(loaded, row, "email");
        if (!isReady(resolved)) {
          outcomes.set(row.id, resolved);
          continue;
        }
        const { subscription, pageUpdate } = resolved;
        // Same rule as the inline path: no address or token, nothing to send.
        if (!subscription.email || !subscription.token) {
          outcomes.set(row.id, {
            status: "skipped",
            reason: "no_email_or_token",
          });
          continue;
        }
        const group = groups.get(row.subjectKey) ?? { pageUpdate, items: [] };
        group.items.push({ row, sub: subscription });
        groups.set(row.subjectKey, group);
      }

      // The lane claims at most 100 rows, Resend's batch limit, so the claim is
      // the chunk. Groups not completed by the cutoffs are left out of the map
      // to retry, so a group the provider accepted is never sent twice.
      const stopStarting = new AbortController();
      const onAbort = () => stopStarting.abort();
      if (ctx.signal.aborted) onAbort();
      else ctx.signal.addEventListener("abort", onAbort, { once: true });
      const startTimer = setTimeout(onAbort, EMAIL_START_CUTOFF_MS);
      let returnTimer: ReturnType<typeof setTimeout> | undefined;
      const returnBy = new Promise<void>((resolve) => {
        returnTimer = setTimeout(resolve, EMAIL_RETURN_CUTOFF_MS);
      });

      const retryable: string[] = [];
      const work = [...groups];
      let sent: (PageUpdateBatchResult | undefined)[];
      try {
        sent = await mapLimitUntil(
          work,
          EMAIL_SEND_CONCURRENCY,
          ([, { pageUpdate, items }]) => {
            // a claim returns its rows in no fixed order; the key needs one
            items.sort((a, b) => a.row.id - b.row.id);
            const subscriptions = items.map((i) => i.sub);
            return deps.sendEmailBatch({
              subscriptions,
              pageUpdate,
              idempotencyKey: emailBatchIdempotencyKey(
                items.map((i) => i.row.id),
                pageUpdateEmailFingerprint(subscriptions, pageUpdate),
              ),
              signal: ctx.signal,
            });
          },
          stopStarting.signal,
          returnBy,
        );
      } finally {
        clearTimeout(startTimer);
        clearTimeout(returnTimer);
        ctx.signal.removeEventListener("abort", onAbort);
      }

      for (const [index, [subjectKey, { items }]] of work.entries()) {
        const result = sent[index];
        if (!result) continue;
        if (result.ok) {
          for (const { row } of items) {
            outcomes.set(row.id, { status: "delivered" });
          }
        } else if (!result.retryable) {
          for (const { row } of items) {
            outcomes.set(row.id, {
              status: "dead",
              error: `resend: ${result.code}`,
            });
          }
        } else {
          // Left out of the map: a retry for these rows only.
          retryable.push(result.code);
          logger.warn("Subscriber email batch failed; rows will retry", {
            subject_key: subjectKey,
            rows: items.length,
            error_code: result.code,
          });
        }
      }

      // Nothing in the claim completed: throw, so the retry records why.
      if (groups.size > 0 && outcomes.size === 0) {
        throw new Error(
          retryable[0] === undefined
            ? "resend: no batch completed in time"
            : `resend: ${retryable[0]}`,
        );
      }
      return outcomes;
    },
    onDead,
  };

  const webhook: Handler<PageUpdateDeliveryPayload, PageUpdateDeliveries> = {
    load: deps.load,
    async deliver(row, loaded, ctx) {
      const resolved = resolveRow(loaded, row, "webhook");
      if (!isReady(resolved)) return resolved;
      try {
        await deps.sendWebhook({
          subscription: resolved.subscription,
          pageUpdate: resolved.pageUpdate,
          idempotencyKey: row.dedupKey,
          signal: ctx.signal,
        });
      } catch (error) {
        // 5xx, 429, timeouts and network errors retry; other 4xx and a URL
        // that may not be fetched are final.
        if (
          error instanceof WebhookSendError &&
          !isRetryableWebhookError(error)
        ) {
          return { status: "dead", error: webhookError(error) };
        }
        throw new Error(webhookError(error));
      }
      return { status: "delivered" };
    },
    onDead,
  };

  const slack: Handler<PageUpdateDeliveryPayload, PageUpdateDeliveries> = {
    load: deps.load,
    async deliver(row, loaded) {
      const resolved = resolveRow(loaded, row, "slack");
      if (!isReady(resolved)) return resolved;
      const result = await deps.sendSlack(
        resolved.subscription,
        resolved.pageUpdate,
      );
      switch (result.status) {
        case "delivered":
        case "duplicate":
          return { status: "delivered" };
        // Deliberately final, like the inline sender: retrying a revoked
        // token for six hours hides the failure a dead letter shows.
        case "token_invalid":
        case "channel_gone":
          return { status: "dead", error: `slack: ${result.code}` };
        case "no_token":
          return { status: "dead", error: "slack: no bot token for team" };
        case "invalid":
          return { status: "dead", error: `slack: ${result.reason}` };
        case "failed":
          throw new Error(`slack: ${result.code ?? "request failed"}`);
      }
    },
    onDead,
  };

  return { fanout, email, webhook, slack };
}

/**
 * Attaches the delivery side of subscriber notifications: the fan-out and the
 * email, webhook and Slack deliveries it writes.
 */
export function attachPageUpdateHandlers(
  outbox: PageUpdateOutbox,
  deps: PageUpdateHandlerDeps = defaultPageUpdateHandlerDeps,
): void {
  const handlers = createPageUpdateHandlers(outbox, deps);
  outbox.handle(pageUpdateFanout, handlers.fanout);
  outbox.handle(pageUpdateEmail, handlers.email);
  outbox.handle(pageUpdateWebhook, handlers.webhook);
  outbox.handle(pageUpdateSlack, handlers.slack);
}
