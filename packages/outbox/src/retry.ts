// A dependency-free port of `withBusyRetry` in packages/services/src/retry.ts:
// the package depends on nothing but @openstatus/db and zod.

const RETRYABLE_CODES = new Set(["SQLITE_BUSY", "SQLITE_LOCKED"]);
const RETRYABLE_MESSAGE = /database is (locked|busy)/i;
const TRANSIENT_SERVER_MESSAGE = /Server returned HTTP status 5\d\d/i;
// Connection never produced a response: undici connect/socket failures and the
// Node codes they wrap ("fetch failed" → AggregateError ETIMEDOUT).
const TRANSIENT_NETWORK_CODES = new Set([
  "ETIMEDOUT",
  "ECONNRESET",
  "ECONNREFUSED",
  "EAI_AGAIN",
  "UND_ERR_CONNECT_TIMEOUT",
  "UND_ERR_SOCKET",
]);
const MAX_ATTEMPTS = 5;
const BASE_DELAY_MS = 25;
const MAX_CAUSE_DEPTH = 10;

/** Walks `err` and its `cause` chain until `match` says yes. */
function someInChain(
  err: unknown,
  match: (value: Record<string, unknown>) => boolean,
): boolean {
  let current: unknown = err;
  for (let depth = 0; depth < MAX_CAUSE_DEPTH; depth++) {
    if (typeof current !== "object" || current === null) return false;
    const value = current as Record<string, unknown>;
    if (match(value)) return true;
    if (!("cause" in value) || value.cause === current) return false;
    current = value.cause;
  }
  return false;
}

export function isRetryableDbError(err: unknown): boolean {
  return someInChain(
    err,
    (value) =>
      (typeof value.code === "string" && RETRYABLE_CODES.has(value.code)) ||
      (typeof value.message === "string" &&
        RETRYABLE_MESSAGE.test(value.message)),
  );
}

// Transient libSQL/Turso 5xx. Safe to retry only for idempotent reads: a 502
// may land after a write partially applied. Gate on the 5xx status or message,
// never on libsql's bare "SERVER_ERROR" code, which also covers 4xx.
export function isTransientServerError(err: unknown): boolean {
  return someInChain(
    err,
    (value) =>
      (typeof value.status === "number" &&
        value.status >= 500 &&
        value.status <= 599) ||
      (typeof value.message === "string" &&
        TRANSIENT_SERVER_MESSAGE.test(value.message)),
  );
}

// Safe to retry only for idempotent reads: a reset may land after a write
// reached the server.
export function isTransientNetworkError(err: unknown): boolean {
  return someInChain(
    err,
    (value) =>
      typeof value.code === "string" && TRANSIENT_NETWORK_CODES.has(value.code),
  );
}

const sleep = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Retries `fn` while `isRetryable` says so, up to five attempts, with an
 * exponential, jittered delay from 25 ms. Rejects with the last error.
 */
export async function withBusyRetry<T>(
  fn: () => Promise<T>,
  isRetryable: (err: unknown) => boolean = isRetryableDbError,
): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await fn();
    } catch (err) {
      if (attempt >= MAX_ATTEMPTS - 1 || !isRetryable(err)) throw err;
      const jitter = 0.8 + Math.random() * 0.4;
      await sleep(BASE_DELAY_MS * 2 ** attempt * jitter);
    }
  }
}

/** Idempotent reads only: also retries transient Turso 5xx and failed connections. */
export const retryRead = <T>(fn: () => Promise<T>): Promise<T> =>
  withBusyRetry(
    fn,
    (err) =>
      isRetryableDbError(err) ||
      isTransientServerError(err) ||
      isTransientNetworkError(err),
  );
