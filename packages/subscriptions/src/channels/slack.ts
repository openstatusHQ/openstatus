import { and, db, desc, eq } from "@openstatus/db";
import { integration, pageSubscriber } from "@openstatus/db/src/schema";
import type {
  ChatPostMessageArguments,
  ChatUpdateArguments,
} from "@slack/web-api";
import { WebClient } from "@slack/web-api";

import type { PageUpdate, Subscription } from "../types";
import { buildReplyMessage, buildRootMessage } from "./slack-blocks";
import {
  type SlackAnchorStore,
  type SlackThreadEvent,
  createRedisAnchorStore,
} from "./slack-store";

interface SlackPostResult {
  ts?: string;
}

export interface SlackClient {
  postMessage(args: ChatPostMessageArguments): Promise<SlackPostResult>;
  update(args: ChatUpdateArguments): Promise<SlackPostResult>;
}

export interface SlackChannelDeps {
  store: SlackAnchorStore;
  /**
   * `singleAttempt`: no SDK retries and a request timeout, for the outbox,
   * which retries itself and whose claim an attempt must not outlast.
   */
  createClient: (
    token: string,
    options?: { singleAttempt?: boolean },
  ) => SlackClient;
  getBotToken: (teamId: string) => Promise<string | null>;
  softUnsubscribe: (subscriberId: number) => Promise<void>;
}

// Channel-scoped terminal errors: this subscriber's destination is gone for
// good, so we stop delivering to that one subscriber.
const CHANNEL_TERMINAL_ERRORS = new Set([
  "channel_not_found",
  "is_archived",
  "channel_is_archived",
]);

// Token-scoped errors: the team's bot token is invalid. This affects every
// subscriber on the team and is recoverable by reinstalling the app, so we
// abort the team's batch WITHOUT unsubscribing anyone — otherwise a broken
// token silently and permanently drops every subscription on the team.
const TOKEN_TERMINAL_ERRORS = new Set([
  "invalid_auth",
  "account_inactive",
  "token_revoked",
  "not_authed",
]);

/**
 * How one delivery to one Slack subscriber ended. `code` is Slack's error code
 * (`channel_not_found`, `token_revoked`, …), never a message.
 */
export type SlackDeliveryResult =
  /**
   * Posted. `tokenInvalid`: the reply went out, but re-rendering the root
   * then found the team's token invalid, so the team's next post will fail.
   */
  | { status: "delivered"; tokenInvalid?: string }
  /** An earlier attempt for this (event, subscriber, update) already posted. */
  | { status: "duplicate" }
  /** The team's bot token is invalid; the subscriber is left intact. */
  | { status: "token_invalid"; code: string }
  /** The channel is gone for good; the subscriber was soft-unsubscribed. */
  | { status: "channel_gone"; code: string }
  /** No bot token stored for the subscriber's team. */
  | { status: "no_token" }
  /** The subscriber or update lacks what a Slack post needs. */
  | { status: "invalid"; reason: string }
  /**
   * Anything else, retriable. `in_flight`: another attempt holds the claim, or
   * died holding it; the claim expires and a later retry posts.
   */
  | { status: "failed"; code?: string };

type SlackCall =
  | { ok: true; result: SlackPostResult }
  | {
      ok: false;
      failure: Exclude<
        SlackDeliveryResult,
        { status: "delivered" | "duplicate" | "no_token" | "invalid" }
      >;
    };

// WebClient throws `WebAPIPlatformError` carrying `data.error`; this is the
// only place we reach into that SDK error shape.
function slackErrorCode(error: Error): string | undefined {
  const data = (error as Error & { data?: { error?: string } }).data;
  return typeof data?.error === "string" ? data.error : undefined;
}

function parseTeamId(channelConfig?: string): string | null {
  if (!channelConfig) return null;
  try {
    const parsed = JSON.parse(channelConfig) as { teamId?: string };
    return parsed.teamId ?? null;
  } catch {
    return null;
  }
}

async function getBotTokenFromDb(teamId: string): Promise<string | null> {
  const row = await db
    .select({ credential: integration.credential })
    .from(integration)
    .where(
      and(
        eq(integration.name, "slack-agent"),
        eq(integration.externalId, teamId),
      ),
    )
    // Slack keeps one live token per (app, team); a reinstall invalidates all
    // earlier ones. If the team is linked to several workspaces, the newest row
    // is the only one holding a valid token.
    .orderBy(desc(integration.updatedAt))
    .get();
  const credential = row?.credential as { botToken?: string } | null;
  return credential?.botToken ?? null;
}

async function softUnsubscribeInDb(subscriberId: number): Promise<void> {
  await db
    .update(pageSubscriber)
    .set({ unsubscribedAt: new Date(), updatedAt: new Date() })
    .where(eq(pageSubscriber.id, subscriberId))
    .run();
}

export function createSlackChannel(deps: SlackChannelDeps) {
  async function runSlack(
    subscriberId: number,
    fn: () => Promise<SlackPostResult>,
  ): Promise<SlackCall> {
    try {
      return { ok: true, result: await fn() };
    } catch (error) {
      if (error instanceof Error) {
        const code = slackErrorCode(error);
        if (code && TOKEN_TERMINAL_ERRORS.has(code)) {
          return { ok: false, failure: { status: "token_invalid", code } };
        }
        if (code && CHANNEL_TERMINAL_ERRORS.has(code)) {
          await deps.softUnsubscribe(subscriberId);
          console.error(
            `slack: terminal error '${code}' for subscriber ${subscriberId} — unsubscribed`,
          );
          return { ok: false, failure: { status: "channel_gone", code } };
        }
        console.error(
          `slack: delivery failed for subscriber ${subscriberId}: ${error.message}`,
        );
        return { ok: false, failure: { status: "failed", code } };
      }
      console.error(`slack: delivery failed for subscriber ${subscriberId}`);
      return { ok: false, failure: { status: "failed" } };
    }
  }

  // Every event kind threads: the first delivered update becomes the root,
  // later ones reply under it and re-render the root.
  async function deliverThreaded(
    client: SlackClient,
    sub: Subscription,
    channelId: string,
    pageUpdate: PageUpdate,
  ): Promise<SlackDeliveryResult> {
    const event: SlackThreadEvent = {
      kind: pageUpdate.status === "maintenance" ? "maintenance" : "report",
      id: pageUpdate.id,
    };
    const updateId = pageUpdate.updateId;
    if (updateId == null) {
      console.error(`slack: ${event.kind} ${event.id} missing updateId`);
      return { status: "invalid", reason: "missing_update_id" };
    }

    // Atomic dedupe: only the caller that wins this claim posts. A failed
    // post releases it below; a claim nobody confirmed expires and is retried.
    const claimId = crypto.randomUUID();
    const claim = await deps.store.reserveDelivery(
      event,
      sub.id,
      updateId,
      claimId,
    );
    if (claim === "delivered") return { status: "duplicate" };
    if (claim === "in_flight") return { status: "failed", code: "in_flight" };
    // The post went out, so a failed confirm must not fail the delivery.
    const confirm = () =>
      deps.store.confirmDelivery(event, sub.id, updateId, claimId).catch(() => {
        console.error(`slack: confirm failed for subscriber ${sub.id}`);
      });

    const anchor = await deps.store.getAnchor(event, sub.id);
    const root = buildRootMessage(pageUpdate, sub);

    if (!anchor) {
      const res = await runSlack(sub.id, () =>
        client.postMessage({
          channel: channelId,
          attachments: root.attachments,
        }),
      );
      if (!res.ok) {
        await deps.store.releaseDelivery(event, sub.id, updateId, claimId);
        return res.failure;
      }
      // before the anchor write: a throw there must not leave the claim open
      await confirm();
      if (res.result.ts) {
        // Stash this first update so the next one can backfill it into the
        // thread before the root is re-rendered and its content lost.
        await deps.store.setAnchor(event, sub.id, {
          ts: res.result.ts,
          channelId,
          pendingRootReply: buildReplyMessage(pageUpdate),
        });
      }
      return { status: "delivered" };
    }

    // The first update only ever lived in the root. Before we overwrite the
    // root below, post it into the thread so its history is preserved.
    if (anchor.pendingRootReply) {
      const backfill = anchor.pendingRootReply;
      const backfillRes = await runSlack(sub.id, () =>
        client.postMessage({
          channel: anchor.channelId,
          thread_ts: anchor.ts,
          text: backfill.text,
          blocks: backfill.blocks,
        }),
      );
      if (!backfillRes.ok) {
        await deps.store.releaseDelivery(event, sub.id, updateId, claimId);
        return backfillRes.failure;
      }
      // Clear before posting the current reply: if that reply fails and the
      // delivery is retried, the first update must not be backfilled twice.
      await deps.store.setAnchor(event, sub.id, {
        ts: anchor.ts,
        channelId: anchor.channelId,
      });
    }

    const reply = buildReplyMessage(pageUpdate);
    const replyRes = await runSlack(sub.id, () =>
      client.postMessage({
        channel: anchor.channelId,
        thread_ts: anchor.ts,
        text: reply.text,
        blocks: reply.blocks,
      }),
    );
    if (!replyRes.ok) {
      await deps.store.releaseDelivery(event, sub.id, updateId, claimId);
      return replyRes.failure;
    }
    await confirm();

    // Re-render the root so its emoji/status track the latest state. The
    // reply is posted, so any failure here still counts as delivered.
    const updateRes = await runSlack(sub.id, () =>
      client.update({
        channel: anchor.channelId,
        ts: anchor.ts,
        attachments: root.attachments,
      }),
    );
    if (!updateRes.ok && updateRes.failure.status === "token_invalid") {
      return { status: "delivered", tokenInvalid: updateRes.failure.code };
    }
    return { status: "delivered" };
  }

  function destination(
    sub: Subscription,
  ): { channelId: string; teamId: string } | null {
    const channelId = sub.slackChannelId;
    const teamId = parseTeamId(sub.channelConfig);
    if (!channelId || !teamId) return null;
    return { channelId, teamId };
  }

  async function sendNotifications(
    subscriptions: Subscription[],
    pageUpdate: PageUpdate,
  ): Promise<void> {
    const byTeam = new Map<
      string,
      { sub: Subscription; channelId: string }[]
    >();
    for (const sub of subscriptions) {
      if (sub.channelType !== "slack") continue;
      const dest = destination(sub);
      if (!dest) {
        console.error(`slack: subscriber ${sub.id} missing channelId/teamId`);
        continue;
      }
      const members = byTeam.get(dest.teamId) ?? [];
      members.push({ sub, channelId: dest.channelId });
      byTeam.set(dest.teamId, members);
    }

    await Promise.allSettled(
      [...byTeam.entries()].map(async ([teamId, members]) => {
        const token = await deps.getBotToken(teamId);
        if (!token) {
          console.error(`slack: no bot token for team ${teamId}`);
          return;
        }
        const client = deps.createClient(token);
        // Sequential per team so a token failure aborts the batch before
        // hammering Slack with N calls that will all fail identically.
        for (const { sub, channelId } of members) {
          const outcome = await deliverThreaded(
            client,
            sub,
            channelId,
            pageUpdate,
          );
          if (
            outcome.status === "token_invalid" ||
            (outcome.status === "delivered" && outcome.tokenInvalid)
          ) {
            console.error(
              `slack: team ${teamId} bot token invalid — aborting ${members.length} deliveries; subscribers left intact (reconnect the Slack app)`,
            );
            break;
          }
        }
      }),
    );
  }

  /**
   * One delivery to one subscriber, for the outbox: the same threading,
   * dedupe reservation and terminal-error handling as `sendNotifications`,
   * with the outcome returned instead of logged away.
   */
  async function deliver(
    sub: Subscription,
    pageUpdate: PageUpdate,
  ): Promise<SlackDeliveryResult> {
    const dest = destination(sub);
    if (sub.channelType !== "slack" || !dest) {
      return { status: "invalid", reason: "missing_channel_or_team" };
    }
    const token = await deps.getBotToken(dest.teamId);
    if (!token) return { status: "no_token" };
    return deliverThreaded(
      deps.createClient(token, { singleAttempt: true }),
      sub,
      dest.channelId,
      pageUpdate,
    );
  }

  return { sendNotifications, deliver };
}

// One delivery makes at most three calls: far inside the five-minute claim.
const SINGLE_ATTEMPT_TIMEOUT_MS = 8_000;

const defaultChannel = createSlackChannel({
  store: createRedisAnchorStore(),
  createClient: (token, options) => {
    const web = new WebClient(
      token,
      options?.singleAttempt
        ? {
            retryConfig: { retries: 0 },
            rejectRateLimitedCalls: true,
            timeout: SINGLE_ATTEMPT_TIMEOUT_MS,
          }
        : undefined,
    );
    return {
      postMessage: (args) => web.chat.postMessage(args),
      update: (args) => web.chat.update(args),
    };
  },
  getBotToken: getBotTokenFromDb,
  softUnsubscribe: softUnsubscribeInDb,
});

export async function sendSlackNotifications(
  subscriptions: Subscription[],
  pageUpdate: PageUpdate,
): Promise<void> {
  return defaultChannel.sendNotifications(subscriptions, pageUpdate);
}

/** One delivery to one Slack subscriber through the default channel. */
export async function deliverSlackPageUpdate(
  subscription: Subscription,
  pageUpdate: PageUpdate,
): Promise<SlackDeliveryResult> {
  return defaultChannel.deliver(subscription, pageUpdate);
}

export async function validateSlackConfig(
  config: unknown,
): Promise<{ valid: boolean; error?: string }> {
  if (
    config !== null &&
    typeof config === "object" &&
    typeof (config as { teamId?: unknown }).teamId === "string" &&
    (config as { teamId: string }).teamId.length > 0 &&
    typeof (config as { channelId?: unknown }).channelId === "string" &&
    (config as { channelId: string }).channelId.length > 0
  ) {
    return { valid: true };
  }
  return { valid: false, error: "slack config requires teamId and channelId" };
}
