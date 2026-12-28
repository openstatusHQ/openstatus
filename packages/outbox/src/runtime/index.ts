import type { OutboxDb } from "../db-types";
import { createStore } from "../store";
import { type EngineOptions, type Outbox, createOutboxEngine } from "./engine";

export type { Outbox, RetentionSummary, SweepSummary } from "./engine";

export type OutboxOptions<TLanes extends string = string> = Omit<
  EngineOptions<TLanes>,
  "store"
> & {
  /** The client the runtime runs on; used only to build the default store. */
  db?: OutboxDb;
  /** Replaces `createStore(db)`; tests pass an in-memory one. */
  store?: EngineOptions<TLanes>["store"];
};

/**
 * One instance per process. Lanes are configuration: each runs its own drain
 * loop and claims only the kinds attached to it with `handle`.
 */
export function createOutbox<TLanes extends string>(
  options: OutboxOptions<TLanes>,
): Outbox<TLanes> {
  const { db, store, ...rest } = options;
  if (!store && !db) {
    throw new Error("createOutbox needs a db or a store");
  }
  return createOutboxEngine({
    ...rest,
    store: store ?? createStore(db as OutboxDb),
  });
}
