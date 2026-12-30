import { Redis } from "@upstash/redis";

import type { SlackReplyMessage } from "./slack-blocks";

export interface SlackThreadAnchor {
  ts: string;
  channelId: string;
  // The first update lives only in the root message until a second update
  // arrives and re-renders the root. We stash its reply payload here so the
  // next update can backfill it into the thread before it's overwritten.
  pendingRootReply?: SlackReplyMessage;
}

// The entity a thread belongs to. Report and maintenance ids come from
// different tables, so the kind keeps their anchors apart.
export interface SlackThreadEvent {
  kind: "report" | "maintenance";
  id: number;
}

/**
 * `claimed`: this caller posts. `in_flight`: another attempt holds the claim,
 * or died holding it. `delivered`: an earlier attempt posted.
 */
export type SlackReservation = "claimed" | "in_flight" | "delivered";

export interface SlackAnchorStore {
  getAnchor(
    event: SlackThreadEvent,
    subscriberId: number,
  ): Promise<SlackThreadAnchor | null>;
  setAnchor(
    event: SlackThreadEvent,
    subscriberId: number,
    anchor: SlackThreadAnchor,
  ): Promise<void>;
  clearAnchor(event: SlackThreadEvent, subscriberId: number): Promise<void>;
  // Atomically claim delivery of (event, subscriber, update): one op, so two
  // dispatchers can't both post. Only "claimed" may post. `claimId` names this
  // attempt: confirm and release leave a claim another attempt now holds.
  reserveDelivery(
    event: SlackThreadEvent,
    subscriberId: number,
    updateId: number,
    claimId: string,
  ): Promise<SlackReservation>;
  // Mark a claim as posted. An unconfirmed claim expires, so a worker that
  // died between claiming and posting does not block the retry.
  confirmDelivery(
    event: SlackThreadEvent,
    subscriberId: number,
    updateId: number,
    claimId: string,
  ): Promise<void>;
  // Release a claim whose post failed, so the delivery can be retried.
  releaseDelivery(
    event: SlackThreadEvent,
    subscriberId: number,
    updateId: number,
    claimId: string,
  ): Promise<void>;
}

const TTL_SECONDS = 90 * 24 * 60 * 60;
// Longer than one delivery attempt; after it a retry may claim again.
const CLAIM_TTL_SECONDS = 5 * 60;
const CLAIM_PREFIX = "pending:";
const DELIVERED = "1";

// A claim that expired unclaimed is still confirmed: the post went out.
const CONFIRM_SCRIPT = `
local held = redis.call("GET", KEYS[1])
if held == false or held == ARGV[1] then
  redis.call("SET", KEYS[1], ARGV[2], "EX", ARGV[3])
end
return 1`;

const RELEASE_SCRIPT = `
if redis.call("GET", KEYS[1]) == ARGV[1] then
  redis.call("DEL", KEYS[1])
end
return 1`;

function anchorKey(event: SlackThreadEvent, subscriberId: number): string {
  return `slack:${event.kind}:${event.id}:sub:${subscriberId}`;
}

function deliveredKey(
  event: SlackThreadEvent,
  subscriberId: number,
  updateId: number,
): string {
  return `${anchorKey(event, subscriberId)}:update:${updateId}`;
}

let redisClient: Redis | null = null;

function getRedis(): Redis {
  if (!redisClient) {
    redisClient = Redis.fromEnv();
  }
  return redisClient;
}

export function createRedisAnchorStore(): SlackAnchorStore {
  return {
    async getAnchor(event, subscriberId) {
      const raw = await getRedis().get<SlackThreadAnchor>(
        anchorKey(event, subscriberId),
      );
      return raw ?? null;
    },
    async setAnchor(event, subscriberId, anchor) {
      await getRedis().set(anchorKey(event, subscriberId), anchor, {
        ex: TTL_SECONDS,
      });
    },
    async clearAnchor(event, subscriberId) {
      await getRedis().del(anchorKey(event, subscriberId));
    },
    async reserveDelivery(event, subscriberId, updateId, claimId) {
      const key = deliveredKey(event, subscriberId, updateId);
      const res = await getRedis().set(key, CLAIM_PREFIX + claimId, {
        ex: CLAIM_TTL_SECONDS,
        nx: true,
      });
      if (res === "OK") return "claimed";
      const held = await getRedis().get<unknown>(key);
      // a claim that expired between the two calls is retried, not re-read
      return held === null || String(held).startsWith(CLAIM_PREFIX)
        ? "in_flight"
        : "delivered";
    },
    async confirmDelivery(event, subscriberId, updateId, claimId) {
      await getRedis().eval(
        CONFIRM_SCRIPT,
        [deliveredKey(event, subscriberId, updateId)],
        [CLAIM_PREFIX + claimId, DELIVERED, String(TTL_SECONDS)],
      );
    },
    async releaseDelivery(event, subscriberId, updateId, claimId) {
      await getRedis().eval(
        RELEASE_SCRIPT,
        [deliveredKey(event, subscriberId, updateId)],
        [CLAIM_PREFIX + claimId],
      );
    },
  };
}

export function createMemoryAnchorStore(): SlackAnchorStore {
  const anchors = new Map<string, SlackThreadAnchor>();
  // a claim id while pending, `true` once delivered
  const deliveries = new Map<string, string | true>();
  return {
    async getAnchor(event, subscriberId) {
      return anchors.get(anchorKey(event, subscriberId)) ?? null;
    },
    async setAnchor(event, subscriberId, anchor) {
      anchors.set(anchorKey(event, subscriberId), anchor);
    },
    async clearAnchor(event, subscriberId) {
      anchors.delete(anchorKey(event, subscriberId));
    },
    async reserveDelivery(event, subscriberId, updateId, claimId) {
      const key = deliveredKey(event, subscriberId, updateId);
      const held = deliveries.get(key);
      if (held !== undefined) return held === true ? "delivered" : "in_flight";
      deliveries.set(key, claimId);
      return "claimed";
    },
    async confirmDelivery(event, subscriberId, updateId, claimId) {
      const key = deliveredKey(event, subscriberId, updateId);
      const held = deliveries.get(key);
      if (held === undefined || held === claimId) deliveries.set(key, true);
    },
    async releaseDelivery(event, subscriberId, updateId, claimId) {
      const key = deliveredKey(event, subscriberId, updateId);
      if (deliveries.get(key) === claimId) deliveries.delete(key);
    },
  };
}
