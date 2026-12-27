import type { z } from "zod";

import type { SettleStatement } from "./db-types";

/**
 * One row of the `outbox` table. Kept as an explicit type so the runtime does
 * not depend on the table module; `store.ts` asserts it matches the table.
 * Timestamps are unix seconds.
 */
export type OutboxRow = {
  id: number;
  kind: string;
  dedupKey: string;
  orderingKey: string | null;
  subjectKey: string;
  workspaceId: number | null;
  payload: unknown;
  deliveryStatus: "pending" | "settled";
  outcome: "delivered" | "skipped" | "canceled" | null;
  attempts: number;
  nextAttemptAt: number;
  deadlineAt: number;
  lockedBy: string | null;
  lockedUntil: number | null;
  settledAt: number | null;
  lastError: string | null;
  createdAt: number;
};

/** A claimed row whose payload has been parsed with its kind's schema. */
export type ClaimedRow<TPayload> = Omit<OutboxRow, "payload"> & {
  payload: TPayload;
};

/**
 * What both sides of a kind need: the side that enqueues and the side that
 * delivers. It must import nothing that cannot run on Edge.
 */
export type KindDefinition<TPayload> = {
  kind: string;
  lane: string;
  payload: z.ZodType<TPayload>;
  /** Written to `deadline_at` at enqueue. */
  deadlineSeconds: number;
  /** How long a settled row of this kind is kept. */
  retentionDays: number;
  /** The wait before a retry; defaults to 1 s doubling up to 30 s. */
  backoff?: KindBackoff;
};

/** `min(baseSeconds × 2^attempt, capSeconds)`, jittered over its upper half. */
export type KindBackoff = {
  baseSeconds: number;
  capSeconds: number;
};

export type EnqueueInput<TPayload> = {
  dedupKey: string;
  subjectKey: string;
  orderingKey?: string | null;
  workspaceId?: number | null;
  payload: TPayload;
  /**
   * Delays the first attempt: `next_attempt_at = now + delaySeconds`. A
   * non-negative integer.
   */
  delaySeconds?: number;
  /**
   * Overrides the kind's deadline for this row. Counted from the first
   * attempt, so `deadline_at = now + delaySeconds + deadlineSeconds`. A
   * positive integer.
   */
  deadlineSeconds?: number;
};

/** A handler throws to retry; these are the outcomes it returns. */
export type DeliveryOutcome =
  | { status: "delivered" }
  | { status: "skipped"; reason: string }
  | { status: "dead"; error: string };

export type DeliveryContext = {
  /** Aborted when the handler's timeout passes or the outbox is stopping. */
  signal: AbortSignal;
};

/**
 * One dead letter, as `onDead` sees it. `row` is the raw row; `payload` is its
 * payload parsed with the kind's schema, or `null` when it did not parse (the
 * row died for that reason, or the sweep retired it).
 */
export type DeadEntry<TPayload> = {
  row: OutboxRow;
  payload: TPayload | null;
  error: string;
};

/**
 * A handler has `deliver` or `deliverBatch`, never both. `deliverBatch` gets
 * every row of its kind in the claim and returns an outcome per row id; a row
 * missing from the map, or a throw, is a retry.
 */
export type Handler<TPayload, TDeps = undefined> = {
  /** Per attempt (`deliver`) or per batch call (`deliverBatch`). */
  timeoutMs?: number;
  /**
   * One batched read for the whole claim, bounded by `timeoutMs`. A throw or
   * a timeout retries every row of the kind in the claim.
   */
  load?: (rows: ClaimedRow<TPayload>[], ctx: DeliveryContext) => Promise<TDeps>;
  deliver?: (
    row: ClaimedRow<TPayload>,
    deps: TDeps,
    ctx: DeliveryContext,
  ) => Promise<DeliveryOutcome>;
  deliverBatch?: (
    rows: ClaimedRow<TPayload>[],
    deps: TDeps,
    ctx: DeliveryContext,
  ) => Promise<Map<number, DeliveryOutcome>>;
  /**
   * Extra writes that commit in the same batch as the delivered rows. They run
   * even if a row was forgotten mid-send, so they must be safe without it.
   */
  settleStatements?: (rows: ClaimedRow<TPayload>[]) => SettleStatement[];
  /**
   * Best-effort, after the settle committed, bounded by `timeoutMs`. A throw
   * is logged, not rethrown.
   */
  onDelivered?: (rows: ClaimedRow<TPayload>[]) => Promise<void> | void;
  /**
   * Best-effort, after the dead letters committed, bounded by `timeoutMs`.
   * Fires for every row this process moved to the dead letters, including a
   * payload that did not parse and a row the expiry sweep retired.
   */
  onDead?: (entries: DeadEntry<TPayload>[]) => Promise<void> | void;
};

export type LaneConfig = {
  /** Rows per claim. */
  batch: number;
  /** `deliver` calls, or `deliverBatch` calls, in flight at once. */
  concurrency: number;
  /** Set for a lane whose rows are written outside this process. */
  pollMs?: number;
};

export type DrainSummary = {
  claimed: number;
  delivered: number;
  skipped: number;
  released: number;
  retried: number;
  dead: number;
  /** Time until the earliest backoff this drain wrote. */
  nextRetryMs: number | null;
};

export type OutboxLogger = {
  info: (message: string, properties?: Record<string, unknown>) => void;
  warn: (message: string, properties?: Record<string, unknown>) => void;
  error: (message: string, properties?: Record<string, unknown>) => void;
};

/**
 * Everything the runtime needs from the database. `createStore(db)` in
 * `store.ts` implements it; the runtime's tests use an in-memory one.
 */
export type Store = {
  /**
   * Read-only probe: would `claim` with this lease take any row of these kinds
   * right now? The same predicate, ordering check included.
   */
  hasDue: (args: { kinds: string[]; leaseSeconds: number }) => Promise<boolean>;
  /**
   * Skips rows with an older pending row on their ordering key, unless that row
   * is past `deadline + leaseSeconds`: it can no longer be sending.
   */
  claim: (args: {
    workerId: string;
    kinds: string[];
    limit: number;
    leaseSeconds: number;
  }) => Promise<OutboxRow[]>;
  /**
   * Records a send. Applies to pending rows and to rows canceled while the
   * send was in flight (it was sent); a row already gone is untouched.
   */
  settleDelivered: (
    ids: number[],
    extraStatements?: SettleStatement[],
  ) => Promise<void>;
  /** Pending rows `workerId` still holds. */
  settleSkipped: (
    entries: { id: number; reason: string }[],
    workerId: string,
  ) => Promise<void>;
  /**
   * Pending rows `workerId` still holds: a peer may have reclaimed one whose
   * lease lapsed. Writes `next_attempt_at = unixepoch() + delaySeconds`.
   */
  reschedule: (
    entries: { id: number; error: string; delaySeconds: number }[],
    workerId: string,
  ) => Promise<void>;
  /** Rows `workerId` still holds. */
  release: (ids: number[], workerId: string) => Promise<void>;
  releaseWorker: (args: {
    workerId: string;
    exceptIds: number[];
  }) => Promise<void>;
  /**
   * Moves rows that are still pending to the dead-letter table, in one batch,
   * and returns the ids it moved. A row canceled, settled or already moved by
   * another machine is left alone and not returned.
   */
  deadLetter: (
    entries: { row: OutboxRow; error: string }[],
  ) => Promise<number[]>;
  /** Pending rows whose deadline passed before `before` (unix seconds). */
  listExpired: (args: {
    before: number;
    limit: number;
  }) => Promise<OutboxRow[]>;
  /**
   * One retention batch for a kind: roll the counts of up to `batch` settled
   * rows older than `cutoff` into `outbox_summary` and delete them, in one
   * transaction. Returns how many rows it deleted.
   */
  prune: (args: {
    kind: string;
    cutoff: number;
    batch: number;
  }) => Promise<number>;
  /**
   * Kinds with settled rows, other than `exclude`: retention reaches the rows
   * of a kind no handler is attached to any more.
   */
  settledKinds: (args: { exclude: string[] }) => Promise<string[]>;
  /** The same for dead letters older than `cutoff`, rolled into `failed`. */
  pruneDeadLetters: (args: {
    cutoff: number;
    batch: number;
  }) => Promise<number>;
};

export type SubjectCounts = {
  delivered: number;
  skipped: number;
  canceled: number;
  pending: number;
  failed: number;
};
