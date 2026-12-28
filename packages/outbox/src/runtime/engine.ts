import type { SettleStatement } from "../db-types";
import type {
  ClaimedRow,
  DeadEntry,
  DeliveryOutcome,
  DrainSummary,
  Handler,
  KindBackoff,
  KindDefinition,
  LaneConfig,
  OutboxLogger,
  OutboxRow,
  Store,
} from "../types";
import {
  DEFAULT_TIMEOUT_MS,
  backoffMs,
  errorMessage,
  laneWorstCaseMs,
  leaseSeconds,
  runPool,
  withTimeout,
} from "./timing";

/**
 * A pending row is retired by the sweep this long after its deadline, and at
 * least one lease more: by then no claim can still be sending it.
 */
const MIN_EXPIRED_GRACE_SECONDS = 5 * 60;
const SWEEP_BATCH = 200;
const PRUNE_BATCH = 1000;
const DEAD_LETTER_RETENTION_DAYS = 90;
/** Settled rows of a kind no handler is attached to any more. */
const UNATTACHED_RETENTION_DAYS = 45;
const DAY_SECONDS = 24 * 60 * 60;
/** Stops a store that never shrinks from turning a loop into a hot spin. */
const MAX_BATCHES = 1000;
const STOP_SLACK_MS = 5_000;

export type EngineOptions<TLanes extends string = string> = {
  store: Store;
  /** Defaults to `crypto.randomUUID()`. */
  workerId?: string;
  lanes: Record<TLanes, LaneConfig>;
  logger?: OutboxLogger;
  /** Milliseconds; defaults to `Date.now`. */
  now?: () => number;
  /** Backoff jitter; defaults to `Math.random`. */
  random?: () => number;
};

export type SweepSummary = { deadLettered: number };

export type RetentionSummary = {
  /** Settled rows deleted, per kind. */
  pruned: Record<string, number>;
  deadLetters: number;
};

export type Outbox<TLanes extends string = string> = {
  readonly workerId: string;
  /** Attach the delivery side of a kind. Call before `start()`. */
  handle: <TPayload, TDeps = undefined>(
    definition: KindDefinition<TPayload>,
    handler: Handler<TPayload, TDeps>,
  ) => void;
  /** Starts the poll timers and drains every lane with a handler once. */
  start: () => void;
  /**
   * Waits for drains up to `graceMs` (default: largest handler timeout + 5 s),
   * then hands back only claimed rows whose send has not started.
   */
  stop: (graceMs?: number) => Promise<void>;
  /** In-process wake, after rows for that lane committed. */
  wake: (lane: TLanes) => void;
  /**
   * Runs one lane's drain loop, or every lane's, until a claim comes back
   * short. A lane whose loop is already running gets one more pass, and the
   * call waits for it rather than starting a second loop beside it.
   */
  drain: (lane?: TLanes) => Promise<DrainSummary>;
  // Spelled out rather than named, so a host's inferred return types do not
  // need these aliases exported from the package root.
  sweepExpired: () => Promise<{ deadLettered: number }>;
  runRetention: () => Promise<{
    pruned: Record<string, number>;
    deadLetters: number;
  }>;
};

type AnyHandler = Handler<unknown, unknown>;
type Registered = { definition: KindDefinition<unknown>; handler: AnyHandler };

// safe because a handler only ever receives rows whose payload was parsed
// with the schema of the definition it was registered under, so erasing its
// type parameters for the registry cannot pair it with another payload.
function eraseHandler<TPayload, TDeps>(
  handler: Handler<TPayload, TDeps>,
): AnyHandler {
  return handler as unknown as AnyHandler;
}

type DeadResult = {
  type: "dead";
  row: OutboxRow;
  /** `null` when the payload did not parse. */
  payload: unknown;
  parsed: boolean;
  error: string;
};

type RetryResult = {
  type: "retry";
  row: OutboxRow;
  error: string;
  /** Written as `next_attempt_at = unixepoch() + delaySeconds`. */
  delaySeconds: number;
  /** From now until the row is due again. */
  wakeInMs: number;
};

type Result =
  | { type: "delivered"; row: ClaimedRow<unknown>; raw: OutboxRow }
  | { type: "skipped"; row: OutboxRow; reason: string }
  | { type: "released"; row: OutboxRow }
  | RetryResult
  | DeadResult;

/** A row to retry: its raw row, its parsed payload and why. */
type RetryItem = { row: OutboxRow; payload: unknown; error: string };

type LoopResult = { summary: DrainSummary; error: unknown };

type LaneState = {
  name: string;
  config: LaneConfig;
  /** The lane's drain loop, while it runs. */
  running: Promise<LoopResult> | null;
  /** A wake arrived while the loop was running: run one more pass. */
  wakePending: boolean;
  retryTimers: Set<ReturnType<typeof setTimeout>>;
  pollTimer: ReturnType<typeof setInterval> | null;
  polling: boolean;
};

const noopLogger: OutboxLogger = {
  info: () => {},
  warn: () => {},
  error: () => {},
};

function emptySummary(): DrainSummary {
  return {
    claimed: 0,
    delivered: 0,
    skipped: 0,
    released: 0,
    retried: 0,
    dead: 0,
    nextRetryMs: null,
  };
}

function addSummary(total: DrainSummary, summary: DrainSummary): void {
  total.claimed += summary.claimed;
  total.delivered += summary.delivered;
  total.skipped += summary.skipped;
  total.released += summary.released;
  total.retried += summary.retried;
  total.dead += summary.dead;
  if (summary.nextRetryMs !== null) {
    total.nextRetryMs =
      total.nextRetryMs === null
        ? summary.nextRetryMs
        : Math.min(total.nextRetryMs, summary.nextRetryMs);
  }
}

function groupBy<T>(items: T[], key: (item: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const k = key(item);
    const group = groups.get(k);
    if (group) group.push(item);
    else groups.set(k, [item]);
  }
  return groups;
}

function unref(timer: ReturnType<typeof setTimeout>): void {
  (timer as { unref?: () => void }).unref?.();
}

export function createOutboxEngine<TLanes extends string>(
  options: EngineOptions<TLanes>,
): Outbox<TLanes> {
  const store = options.store;
  const workerId = options.workerId ?? crypto.randomUUID();
  const logger = options.logger ?? noopLogger;
  const now = options.now ?? Date.now;
  const random = options.random ?? Math.random;

  const handlers = new Map<string, Registered>();
  const lanes = new Map<string, LaneState>();
  for (const [name, config] of Object.entries<LaneConfig>(options.lanes)) {
    lanes.set(name, {
      name,
      config,
      running: null,
      wakePending: false,
      retryTimers: new Set(),
      pollTimer: null,
      polling: false,
    });
  }

  let started = false;
  let stopping = false;
  let stopPromise: Promise<void> | null = null;
  const stopController = new AbortController();

  // Claimed and not yet committed. Stopping hands none of these to the peer
  // except `releasable`: a started send can still succeed, and a succeeded one
  // is not recorded until the commit.
  const uncommitted = new Set<number>();
  // Claimed rows whose send has not started and that have no outcome yet.
  // Once `stopping` is set, none of them will start.
  const releasable = new Set<number>();
  // Rows `stop()` already handed back; their drain must not release them a
  // second time, by then the lease may be the peer's.
  const releasedByStop = new Set<number>();
  const activeDrains = new Set<Promise<DrainSummary>>();

  function kindsOf(lane: string): Registered[] {
    return [...handlers.values()].filter(
      (entry) => entry.definition.lane === lane,
    );
  }

  function timeoutOf(entry: Registered): number {
    return entry.handler.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  }

  function maxTimeout(): number {
    let max = DEFAULT_TIMEOUT_MS;
    for (const entry of handlers.values()) {
      max = Math.max(max, timeoutOf(entry));
    }
    return max;
  }

  function laneLeaseSeconds(lane: LaneState): number {
    return leaseSeconds(
      laneWorstCaseMs({
        batch: lane.config.batch,
        concurrency: lane.config.concurrency,
        kinds: kindsOf(lane.name).map((entry) => ({
          timeoutMs: timeoutOf(entry),
          batched: typeof entry.handler.deliverBatch === "function",
          hasLoad: typeof entry.handler.load === "function",
        })),
      }),
    );
  }

  /**
   * One delay from the most attempts, so the rows come back due together and a
   * batch handler sees them again. The backoff is written to the row, not slept
   * through, so a retry survives this process; past the deadline a row is dead.
   */
  function retryTogether(
    items: RetryItem[],
    backoff: KindBackoff | undefined,
  ): Result[] {
    if (items.length === 0) return [];
    const attempts = Math.max(...items.map(({ row }) => row.attempts));
    const delaySeconds = Math.ceil(backoffMs(attempts, random, backoff) / 1000);
    const nowMs = now();
    const dueAt = Math.floor(nowMs / 1000) + delaySeconds;
    return items.map(({ row, payload, error }): Result => {
      if (dueAt >= row.deadlineAt) {
        return { type: "dead", row, payload, parsed: true, error };
      }
      return {
        type: "retry",
        row,
        error,
        delaySeconds,
        wakeInMs: Math.max(0, dueAt * 1000 - nowMs),
      };
    });
  }

  /** The result of an outcome, or the reason the row has to be retried. */
  function fromOutcome(
    raw: OutboxRow,
    claimed: ClaimedRow<unknown>,
    outcome: DeliveryOutcome | undefined,
  ): Result | string {
    switch (outcome?.status) {
      case "delivered":
        return { type: "delivered", row: claimed, raw };
      case "skipped":
        return { type: "skipped", row: raw, reason: outcome.reason };
      case "dead":
        return {
          type: "dead",
          row: raw,
          payload: claimed.payload,
          parsed: true,
          error: outcome.error,
        };
      default:
        return outcome === undefined
          ? "no outcome returned for row"
          : "unknown delivery outcome";
    }
  }

  async function runHook(
    name: "onDelivered" | "onDead",
    kind: string,
    timeoutMs: number,
    fn: () => Promise<void> | void,
  ): Promise<void> {
    try {
      // Bounded, so a hung hook cannot hold the lane's loop.
      await withTimeout(
        async () => {
          await fn();
        },
        timeoutMs,
        stopController.signal,
      );
    } catch (error) {
      logger.warn(`Outbox ${name} hook failed`, {
        kind,
        error_message: errorMessage(error),
      });
    }
  }

  /**
   * Moves the rows that are still pending to the dead letters. Logs and
   * returns only the ones this call moved: a row canceled meanwhile, or moved
   * by another machine first, is not this call's dead letter.
   */
  async function commitDead(entries: DeadResult[]): Promise<DeadResult[]> {
    if (entries.length === 0) return [];
    const moved = new Set(
      await store.deadLetter(entries.map(({ row, error }) => ({ row, error }))),
    );
    const committed = entries.filter((entry) => moved.has(entry.row.id));
    for (const { row, error } of committed) {
      logger.error("Outbox row dead-lettered", {
        outbox_id: row.id,
        kind: row.kind,
        subject_key: row.subjectKey,
        attempts: row.attempts,
        error_message: error,
      });
    }
    return committed;
  }

  /**
   * One line per kind and subject of a claim: the only trace a clean delivery
   * leaves outside the tables. Released rows are not an outcome and not counted.
   */
  function logSettled(
    lane: string,
    delivered: ClaimedRow<unknown>[],
    skipped: { row: OutboxRow; reason: string }[],
    retried: RetryResult[],
    dead: DeadResult[],
  ): void {
    type Line = {
      lane: string;
      kind: string;
      subject_key: string;
      workspace_id: number | null;
      delivered: number;
      skipped: number;
      retried: number;
      dead: number;
      max_attempts: number;
      skip_reasons?: string[];
      retry_error?: string;
    };
    const lines = new Map<string, Line>();
    const lineOf = (row: {
      kind: string;
      subjectKey: string;
      workspaceId: number | null;
      attempts: number;
    }): Line => {
      const key = JSON.stringify([row.kind, row.subjectKey]);
      let line = lines.get(key);
      if (!line) {
        line = {
          lane,
          kind: row.kind,
          subject_key: row.subjectKey,
          workspace_id: row.workspaceId,
          delivered: 0,
          skipped: 0,
          retried: 0,
          dead: 0,
          max_attempts: 0,
        };
        lines.set(key, line);
      }
      line.max_attempts = Math.max(line.max_attempts, row.attempts);
      return line;
    };

    for (const row of delivered) lineOf(row).delivered += 1;
    for (const { row, reason } of skipped) {
      const line = lineOf(row);
      line.skipped += 1;
      const reasons = (line.skip_reasons ??= []);
      if (!reasons.includes(reason) && reasons.length < 5) reasons.push(reason);
    }
    for (const { row, error } of retried) {
      const line = lineOf(row);
      line.retried += 1;
      line.retry_error ??= error.slice(0, 500);
    }
    for (const { row } of dead) lineOf(row).dead += 1;

    for (const line of lines.values()) logger.info("Outbox rows settled", line);
  }

  async function runDeadHooks(entries: DeadResult[]): Promise<void> {
    for (const [kind, group] of groupBy(entries, (entry) => entry.row.kind)) {
      const entry = handlers.get(kind);
      const onDead = entry?.handler.onDead;
      if (!entry || !onDead) continue;
      const hookEntries: DeadEntry<unknown>[] = group.map((dead) => ({
        row: dead.row,
        payload: dead.parsed ? dead.payload : null,
        error: dead.error,
      }));
      await runHook("onDead", kind, timeoutOf(entry), () =>
        onDead(hookEntries),
      );
    }
  }

  async function runDrain(lane: LaneState): Promise<DrainSummary> {
    const entries = kindsOf(lane.name);
    // A lane with nothing attached never touches the database.
    if (entries.length === 0) return emptySummary();

    const { batch } = lane.config;
    const rows = await store.claim({
      workerId,
      kinds: entries.map((entry) => entry.definition.kind),
      limit: batch,
      leaseSeconds: laneLeaseSeconds(lane),
    });
    if (rows.length === 0) return emptySummary();

    for (const row of rows) {
      uncommitted.add(row.id);
      releasable.add(row.id);
    }
    try {
      return await settleClaim(lane, rows);
    } finally {
      for (const row of rows) {
        uncommitted.delete(row.id);
        releasable.delete(row.id);
        releasedByStop.delete(row.id);
      }
    }
  }

  /** A row has an outcome, or its send started: stop must not hand it back. */
  function hold(ids: number[]): void {
    for (const id of ids) releasable.delete(id);
  }

  async function settleClaim(
    lane: LaneState,
    rows: OutboxRow[],
  ): Promise<DrainSummary> {
    const results: Result[] = [];
    const prepared: {
      entry: Registered;
      raw: Map<number, OutboxRow>;
      claimed: ClaimedRow<unknown>[];
      deps: unknown;
      loadError: string | null;
    }[] = [];

    for (const [kind, kindRows] of groupBy(rows, (row) => row.kind)) {
      const entry = handlers.get(kind);
      if (!entry) {
        // Detached between the claim and now; hand the rows back.
        for (const row of kindRows) results.push({ type: "released", row });
        continue;
      }
      const raw = new Map<number, OutboxRow>();
      const claimed: ClaimedRow<unknown>[] = [];
      for (const row of kindRows) {
        const parsed = entry.definition.payload.safeParse(row.payload);
        if (parsed.success) {
          raw.set(row.id, row);
          claimed.push({ ...row, payload: parsed.data });
        } else {
          hold([row.id]);
          results.push({
            type: "dead",
            row,
            payload: null,
            parsed: false,
            error: `payload did not parse: ${parsed.error.message}`,
          });
        }
      }
      if (claimed.length > 0) {
        prepared.push({
          entry,
          raw,
          claimed,
          deps: undefined,
          loadError: null,
        });
      }
    }

    // One batched read per kind for the whole claim, bounded like a send.
    await Promise.all(
      prepared.map(async (kindWork) => {
        const load = kindWork.entry.handler.load;
        if (!load || stopping) return;
        try {
          kindWork.deps = await withTimeout(
            (signal) => load(kindWork.claimed, { signal }),
            timeoutOf(kindWork.entry),
            stopController.signal,
          );
        } catch (error) {
          kindWork.loadError = errorMessage(error);
        }
      }),
    );

    const tasks: (() => Promise<Result[]>)[] = [];
    for (const kindWork of prepared) {
      const { entry, raw, claimed, deps, loadError } = kindWork;
      const handler = entry.handler;
      const timeout = timeoutOf(entry);
      const backoff = entry.definition.backoff;
      const rawOf = (row: ClaimedRow<unknown>) => raw.get(row.id) as OutboxRow;
      const itemOf = (row: ClaimedRow<unknown>, error: string) => ({
        row: rawOf(row),
        payload: row.payload,
        error,
      });

      if (loadError !== null && !stopping) {
        hold(claimed.map((row) => row.id));
        results.push(
          ...retryTogether(
            claimed.map((row) => itemOf(row, loadError)),
            backoff,
          ),
        );
        continue;
      }

      const deliver = handler.deliver;
      const deliverBatch = handler.deliverBatch;
      if (deliver) {
        for (const row of claimed) {
          tasks.push(async () => {
            if (stopping) return [{ type: "released", row: rawOf(row) }];
            hold([row.id]);
            try {
              const outcome = await withTimeout(
                (signal) => deliver(row, deps, { signal }),
                timeout,
                stopController.signal,
              );
              const result = fromOutcome(rawOf(row), row, outcome);
              return typeof result === "string"
                ? retryTogether([itemOf(row, result)], backoff)
                : [result];
            } catch (error) {
              return retryTogether([itemOf(row, errorMessage(error))], backoff);
            }
          });
        }
      } else if (deliverBatch) {
        tasks.push(async () => {
          if (stopping) {
            return claimed.map((row) => ({
              type: "released" as const,
              row: rawOf(row),
            }));
          }
          hold(claimed.map((row) => row.id));
          try {
            const outcomes = await withTimeout(
              (signal) => deliverBatch(claimed, deps, { signal }),
              timeout,
              stopController.signal,
            );
            const settled: Result[] = [];
            const retry: RetryItem[] = [];
            for (const row of claimed) {
              const result = fromOutcome(rawOf(row), row, outcomes.get(row.id));
              if (typeof result === "string") retry.push(itemOf(row, result));
              else settled.push(result);
            }
            // Every row this call leaves for later comes back together.
            return [...settled, ...retryTogether(retry, backoff)];
          } catch (error) {
            const message = errorMessage(error);
            return retryTogether(
              claimed.map((row) => itemOf(row, message)),
              backoff,
            );
          }
        });
      }
    }

    for (const taskResults of await runPool(tasks, lane.config.concurrency)) {
      results.push(...taskResults);
    }

    const delivered: ClaimedRow<unknown>[] = [];
    const skipped: { id: number; reason: string }[] = [];
    const skippedRows: { row: OutboxRow; reason: string }[] = [];
    const released: number[] = [];
    const retried: RetryResult[] = [];
    const dead: DeadResult[] = [];
    const deliveredResults: Extract<Result, { type: "delivered" }>[] = [];
    const sort = (result: Result) => {
      switch (result.type) {
        case "delivered":
          deliveredResults.push(result);
          break;
        case "skipped":
          skipped.push({ id: result.row.id, reason: result.reason });
          skippedRows.push({ row: result.row, reason: result.reason });
          break;
        case "released":
          released.push(result.row.id);
          break;
        case "retry":
          retried.push(result);
          break;
        case "dead":
          dead.push(result);
          break;
      }
    };
    for (const result of results) sort(result);

    // The extra statements of each kind are built before anything commits; a
    // kind whose builder throws is not settled and retries with the rest of
    // the claim committing as usual.
    const settles: { ids: number[]; extra: SettleStatement[] }[] = [];
    for (const [kind, group] of groupBy(
      deliveredResults,
      (result) => result.row.kind,
    )) {
      const kindRows = group.map((result) => result.row);
      try {
        const extra =
          handlers.get(kind)?.handler.settleStatements?.(kindRows) ?? [];
        settles.push({ ids: kindRows.map((row) => row.id), extra });
        delivered.push(...kindRows);
      } catch (error) {
        logger.error("Outbox settleStatements failed", {
          kind,
          error_message: errorMessage(error),
        });
        const message = `settleStatements failed: ${errorMessage(error)}`;
        for (const result of retryTogether(
          group.map(({ raw, row }) => ({
            row: raw,
            payload: row.payload,
            error: message,
          })),
          handlers.get(kind)?.definition.backoff,
        )) {
          sort(result);
        }
      }
    }

    for (const { ids, extra } of settles) {
      await store.settleDelivered(ids, extra.length > 0 ? extra : undefined);
    }
    if (skipped.length > 0) await store.settleSkipped(skipped, workerId);
    const toRelease = released.filter((id) => !releasedByStop.has(id));
    if (toRelease.length > 0) await store.release(toRelease, workerId);
    if (retried.length > 0) {
      await store.reschedule(
        retried.map((result) => ({
          id: result.row.id,
          error: result.error,
          delaySeconds: result.delaySeconds,
        })),
        workerId,
      );
    }
    const committedDead = await commitDead(dead);
    logSettled(lane.name, delivered, skippedRows, retried, committedDead);

    // Best-effort, after the commits: a throw here must not undo a settle or
    // take the lane's loop down for a telemetry write.
    for (const [kind, kindRows] of groupBy(delivered, (row) => row.kind)) {
      const entry = handlers.get(kind);
      const onDelivered = entry?.handler.onDelivered;
      if (entry && onDelivered) {
        await runHook("onDelivered", kind, timeoutOf(entry), () =>
          onDelivered(kindRows),
        );
      }
    }
    await runDeadHooks(committedDead);

    return {
      claimed: rows.length,
      delivered: delivered.length,
      skipped: skipped.length,
      released: released.length,
      retried: retried.length,
      dead: committedDead.length,
      nextRetryMs:
        retried.length === 0
          ? null
          : Math.min(...retried.map((result) => result.wakeInMs)),
    };
  }

  function drainOnce(lane: LaneState): Promise<DrainSummary> {
    const drain = runDrain(lane);
    activeDrains.add(drain);
    return drain.finally(() => {
      activeDrains.delete(drain);
    });
  }

  /** Drains until a claim comes back short, so one wake clears a burst. */
  async function drainUntilEmpty(lane: LaneState): Promise<DrainSummary> {
    const total = emptySummary();
    if (kindsOf(lane.name).length === 0) return total;
    for (let i = 0; i < MAX_BATCHES && !stopping; i++) {
      const summary = await drainOnce(lane);
      addSummary(total, summary);
      if (summary.claimed < lane.config.batch) break;
    }
    return total;
  }

  /**
   * The backoff is already durable in `next_attempt_at` and the once-a-minute
   * drain would find it; this only makes the wait match the backoff.
   */
  function scheduleRetryWake(lane: LaneState, delayMs: number): void {
    if (stopping || !started) return;
    const timer = setTimeout(() => {
      lane.retryTimers.delete(timer);
      kick(lane);
    }, delayMs);
    unref(timer);
    lane.retryTimers.add(timer);
  }

  async function runLoop(lane: LaneState): Promise<LoopResult> {
    const total = emptySummary();
    let failure: unknown;
    do {
      lane.wakePending = false;
      try {
        const summary = await drainUntilEmpty(lane);
        addSummary(total, summary);
        if (summary.nextRetryMs !== null && lane.config.pollMs === undefined) {
          scheduleRetryWake(lane, summary.nextRetryMs);
        }
      } catch (error) {
        failure ??= error;
        logger.error("Outbox drain failed", {
          lane: lane.name,
          error_message: errorMessage(error),
        });
      }
    } while (lane.wakePending && !stopping);
    // Cleared in the same tick as the last `wakePending` check, so a wake
    // arriving after it starts a new loop instead of being lost.
    lane.running = null;
    return { summary: total, error: failure };
  }

  /** Starts the lane's loop, or asks the running one for one more pass. */
  function kick(lane: LaneState): void {
    if (stopping) return;
    if (kindsOf(lane.name).length === 0) return;
    if (lane.running) {
      lane.wakePending = true;
      return;
    }
    lane.running = runLoop(lane);
  }

  async function poll(lane: LaneState): Promise<void> {
    if (stopping || lane.polling || lane.running) return;
    const kinds = kindsOf(lane.name).map((entry) => entry.definition.kind);
    if (kinds.length === 0) return;
    lane.polling = true;
    try {
      if (await store.hasDue({ kinds, leaseSeconds: laneLeaseSeconds(lane) })) {
        kick(lane);
      }
    } catch (error) {
      logger.warn("Outbox poll failed", {
        lane: lane.name,
        error_message: errorMessage(error),
      });
    } finally {
      lane.polling = false;
    }
  }

  function laneOf(name: string): LaneState {
    const lane = lanes.get(name);
    if (!lane) throw new Error(`Outbox lane "${name}" is not configured`);
    return lane;
  }

  async function pruneKind(kind: string, cutoff: number): Promise<number> {
    let deleted = 0;
    for (let i = 0; i < MAX_BATCHES; i++) {
      const count = await store.prune({ kind, cutoff, batch: PRUNE_BATCH });
      deleted += count;
      if (count < PRUNE_BATCH) break;
    }
    return deleted;
  }

  return {
    workerId,

    handle(definition, handler) {
      if (handlers.has(definition.kind)) {
        throw new Error(
          `Outbox kind "${definition.kind}" already has a handler`,
        );
      }
      if (!lanes.has(definition.lane)) {
        throw new Error(
          `Outbox kind "${definition.kind}" is on lane "${definition.lane}", which is not configured`,
        );
      }
      const hasDeliver = typeof handler.deliver === "function";
      const hasBatch = typeof handler.deliverBatch === "function";
      if (hasDeliver === hasBatch) {
        throw new Error(
          `Outbox handler for "${definition.kind}" must have exactly one of deliver or deliverBatch`,
        );
      }
      handlers.set(definition.kind, {
        definition: definition as KindDefinition<unknown>,
        handler: eraseHandler(handler),
      });
    },

    start() {
      if (started || stopping) return;
      started = true;
      for (const lane of lanes.values()) {
        const pollMs = lane.config.pollMs;
        if (pollMs !== undefined) {
          const timer = setInterval(() => {
            void poll(lane);
          }, pollMs);
          unref(timer);
          lane.pollTimer = timer;
        }
        // Rows left from before a restart are due now; a lane that is only
        // ever woken in process would otherwise wait for the minute task.
        kick(lane);
      }
    },

    stop(graceMs) {
      if (stopPromise) return stopPromise;
      stopping = true;
      stopPromise = (async () => {
        for (const lane of lanes.values()) {
          for (const timer of lane.retryTimers) clearTimeout(timer);
          lane.retryTimers.clear();
          if (lane.pollTimer !== null) clearInterval(lane.pollTimer);
          lane.pollTimer = null;
        }

        await waitForDrains(graceMs ?? maxTimeout() + STOP_SLACK_MS);
        // Past the grace: tell whatever is still running to give up.
        stopController.abort(new Error("outbox stopping"));

        // A lane with no handlers never claimed anything; neither did an
        // instance with none at all, so it makes no query here either.
        if (handlers.size === 0) return;
        // A row that is sending, or was sent and is not recorded yet, keeps
        // its lease: the peer waits for it to lapse rather than sending it a
        // second time. Only rows whose send never started go back.
        const handBack = [...releasable];
        for (const id of handBack) releasedByStop.add(id);
        await store.releaseWorker({
          workerId,
          exceptIds: [...uncommitted].filter((id) => !releasable.has(id)),
        });
      })();
      return stopPromise;
    },

    wake(name) {
      const lane = laneOf(name);
      if (stopping) return;
      if (!started) {
        lane.wakePending = true;
        return;
      }
      kick(lane);
    },

    async drain(name) {
      const targets = name === undefined ? [...lanes.values()] : [laneOf(name)];
      const results = await Promise.all(
        targets.map((lane) => {
          kick(lane);
          return lane.running ?? null;
        }),
      );
      const total = emptySummary();
      let failure: unknown;
      for (const result of results) {
        if (result === null) continue;
        addSummary(total, result.summary);
        failure ??= result.error;
      }
      if (failure !== undefined) throw failure;
      return total;
    },

    async sweepExpired() {
      const summary: SweepSummary = { deadLettered: 0 };
      // Nothing attached means the instance is not in use yet: no query.
      if (handlers.size === 0) return summary;
      const maxLease = Math.max(
        0,
        ...[...lanes.values()]
          .filter((lane) => kindsOf(lane.name).length > 0)
          .map(laneLeaseSeconds),
      );
      const grace = Math.max(MIN_EXPIRED_GRACE_SECONDS, maxLease + 60);
      const before = Math.floor(now() / 1000) - grace;

      for (let i = 0; i < MAX_BATCHES; i++) {
        const expired = await store.listExpired({ before, limit: SWEEP_BATCH });
        if (expired.length === 0) break;

        const retired = expired.map((row): DeadResult => {
          const parsed = handlers
            .get(row.kind)
            ?.definition.payload.safeParse(row.payload);
          return {
            type: "dead",
            row,
            payload: parsed?.success ? parsed.data : null,
            parsed: parsed?.success === true,
            error:
              row.attempts === 0
                ? "expired before it was claimed"
                : (row.lastError ?? "expired before delivery completed"),
          };
        });

        const committed = await commitDead(retired);
        await runDeadHooks(committed);

        summary.deadLettered += committed.length;
        if (expired.length < SWEEP_BATCH) break;
      }
      return summary;
    },

    async runRetention() {
      const summary: RetentionSummary = { pruned: {}, deadLetters: 0 };
      if (handlers.size === 0) return summary;
      const nowSeconds = Math.floor(now() / 1000);

      for (const { definition } of handlers.values()) {
        summary.pruned[definition.kind] = await pruneKind(
          definition.kind,
          nowSeconds - definition.retentionDays * DAY_SECONDS,
        );
      }

      // Kinds that lost their handler still have settled rows to age out.
      const unattached = await store.settledKinds({
        exclude: [...handlers.keys()],
      });
      for (const kind of unattached) {
        summary.pruned[kind] = await pruneKind(
          kind,
          nowSeconds - UNATTACHED_RETENTION_DAYS * DAY_SECONDS,
        );
      }

      const deadCutoff = nowSeconds - DEAD_LETTER_RETENTION_DAYS * DAY_SECONDS;
      for (let i = 0; i < MAX_BATCHES; i++) {
        const count = await store.pruneDeadLetters({
          cutoff: deadCutoff,
          batch: PRUNE_BATCH,
        });
        summary.deadLetters += count;
        if (count < PRUNE_BATCH) break;
      }
      return summary;
    },
  };

  async function waitForDrains(graceMs: number): Promise<void> {
    const running = [
      ...activeDrains,
      ...[...lanes.values()]
        .map((lane) => lane.running)
        .filter((p): p is Promise<LoopResult> => p !== null),
    ];
    if (running.length === 0) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const grace = new Promise<void>((resolve) => {
      timer = setTimeout(resolve, graceMs);
    });
    await Promise.race([
      Promise.allSettled(running).then(() => undefined),
      grace,
    ]);
    if (timer !== undefined) clearTimeout(timer);
  }
}
