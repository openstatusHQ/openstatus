import type { KindBackoff } from "../types";

/** Used when a handler sets no `timeoutMs`. */
export const DEFAULT_TIMEOUT_MS = 10_000;

/**
 * A lease covers one attempt, not the message, so a worker that dies mid-send
 * hands the row back long before the deadline.
 */
const LEASE_SLACK_MS = 5_000;

export type LaneKindTiming = {
  timeoutMs: number;
  /** `deliverBatch`: one call takes all rows of the kind in the claim. */
  batched: boolean;
  /** Has a `load`, which runs, bounded by its timeout, before any send. */
  hasLoad: boolean;
};

/**
 * Every task of a claim shares one pool, so a row can wait behind all of them,
 * whatever its kind: waves sized by the slowest kind, plus one load timeout.
 */
export function laneWorstCaseMs(args: {
  batch: number;
  concurrency: number;
  kinds: LaneKindTiming[];
}): number {
  if (args.kinds.length === 0) return 0;
  const maxTimeout = Math.max(...args.kinds.map((kind) => kind.timeoutMs));
  const batchedKinds = args.kinds.filter((kind) => kind.batched).length;
  const tasks = args.kinds.some((kind) => !kind.batched)
    ? args.batch
    : Math.min(args.batch, batchedKinds);
  const waves = Math.ceil(tasks / Math.max(1, args.concurrency));
  const load = args.kinds.some((kind) => kind.hasLoad) ? maxTimeout : 0;
  return waves * maxTimeout + load;
}

/** The lease of a claim: the lane's worst case plus slack. */
export function leaseSeconds(worstCaseMs: number): number {
  return Math.ceil((worstCaseMs + LEASE_SLACK_MS) / 1000);
}

/** Used when a kind sets no `backoff`. */
export const DEFAULT_BACKOFF: KindBackoff = Object.freeze({
  baseSeconds: 1,
  capSeconds: 30,
});

/** `min(base × 2^attempt, cap)`, jittered over its upper half. */
export function backoffMs(
  attempt: number,
  random: () => number,
  backoff: KindBackoff = DEFAULT_BACKOFF,
): number {
  const ceiling = Math.min(
    backoff.baseSeconds * 1000 * 2 ** attempt,
    backoff.capSeconds * 1000,
  );
  return ceiling / 2 + random() * (ceiling / 2);
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export class TimeoutError extends Error {
  constructor(timeoutMs: number) {
    super(`timed out after ${timeoutMs}ms`);
    this.name = "TimeoutError";
  }
}

/**
 * Runs `fn` with a signal that aborts when `timeoutMs` passes or `parent`
 * aborts. The timeout also rejects, so a handler that ignores the signal is
 * still bounded.
 */
export async function withTimeout<T>(
  fn: (signal: AbortSignal) => Promise<T>,
  timeoutMs: number,
  parent: AbortSignal,
): Promise<T> {
  const controller = new AbortController();
  const onParentAbort = () => controller.abort(parent.reason);
  if (parent.aborted) controller.abort(parent.reason);
  else parent.addEventListener("abort", onParentAbort, { once: true });

  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      const error = new TimeoutError(timeoutMs);
      controller.abort(error);
      reject(error);
    }, timeoutMs);
  });

  try {
    return await Promise.race([fn(controller.signal), timeout]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
    parent.removeEventListener("abort", onParentAbort);
  }
}

/** Runs every task with at most `limit` in flight. Tasks must not throw. */
export async function runPool<T>(
  tasks: (() => Promise<T>)[],
  limit: number,
): Promise<T[]> {
  const results: T[] = [];
  let next = 0;
  async function worker(): Promise<void> {
    while (next < tasks.length) {
      const index = next++;
      const task = tasks[index];
      if (task) results[index] = await task();
    }
  }
  const workers = Math.max(1, Math.min(limit, tasks.length));
  await Promise.all(Array.from({ length: workers }, () => worker()));
  return results;
}
