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
  // dispatchers can't both post. Only "claimed" may post.
  reserveDelivery(
    event: SlackThreadEvent,
    subscriberId: number,
    updateId: number,
  ): Promise<SlackReservation>;
  // Mark a claim as posted. An unconfirmed claim expires, so a worker that
  // died between claiming and posting does not block the retry.
  confirmDelivery(
    event: SlackThreadEvent,
    subscriberId: number,
    updateId: number,
  ): Promise<void>;
  // Release a reservation whose post failed, so the delivery can be retried.
  releaseDelivery(
    event: SlackThreadEvent,
    subscriberId: number,
    updateId: number,
  ): Promise<void>;
}

const TTL_SECONDS = 90 * 24 * 60 * 60;
// Longer than one delivery attempt; after it a retry may claim again.
const CLAIM_TTL_SECONDS = 5 * 60;
const CLAIM_PENDING = "pending";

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
    async reserveDelivery(event, subscriberId, updateId) {
      const key = deliveredKey(event, subscriberId, updateId);
      const res = await getRedis().set(key, CLAIM_PENDING, {
        ex: CLAIM_TTL_SECONDS,
        nx: true,
      });
      if (res === "OK") return "claimed";
      const held = await getRedis().get<unknown>(key);
      // a claim that expired between the two calls is retried, not re-read
      return held === null || held === CLAIM_PENDING
        ? "in_flight"
        : "delivered";
    },
    async confirmDelivery(event, subscriberId, updateId) {
      await getRedis().set(deliveredKey(event, subscriberId, updateId), 1, {
        ex: TTL_SECONDS,
      });
    },
    async releaseDelivery(event, subscriberId, updateId) {
      await getRedis().del(deliveredKey(event, subscriberId, updateId));
    },
  };
}

export function createMemoryAnchorStore(): SlackAnchorStore {
  const anchors = new Map<string, SlackThreadAnchor>();
  const deliveries = new Map<string, "pending" | "delivered">();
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
    async reserveDelivery(event, subscriberId, updateId) {
      const key = deliveredKey(event, subscriberId, updateId);
      const held = deliveries.get(key);
      if (held) return held === "pending" ? "in_flight" : "delivered";
      deliveries.set(key, "pending");
      return "claimed";
    },
    async confirmDelivery(event, subscriberId, updateId) {
      deliveries.set(deliveredKey(event, subscriberId, updateId), "delivered");
    },
    async releaseDelivery(event, subscriberId, updateId) {
      deliveries.delete(deliveredKey(event, subscriberId, updateId));
    },
  };
}
