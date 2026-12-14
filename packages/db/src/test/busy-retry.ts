// Vitest setup file for every package whose suites share one sqld (see
// `database` in @openstatus/test-utils/vitest).
//
// sqld answers SQLITE_BUSY instead of queueing in two cases the suites cannot
// avoid once test files run in parallel: a statement that arrives while the WAL
// is being checkpointed, and a deferred batch whose read snapshot went stale
// before its first write. Neither statement was applied, so sending it again is
// safe, and that is all this does: `execute` and `batch` on the shared client
// are retried with backoff.
//
// It is installed on the client, not around call sites, because the refused
// statement is as often one the code under test issued as one the test did.
// Interactive transactions are left alone: one cannot be replayed from here,
// and `withTransaction` in @openstatus/services already retries it whole.

import { db } from "../db";

const RETRYABLE_CODES = new Set(["SQLITE_BUSY", "SQLITE_LOCKED"]);
const MAX_ATTEMPTS = 8;
const BASE_DELAY_MS = 20;
const INSTALLED = Symbol.for("openstatus.db.test.busy-retry");

function isBusy(err: unknown): boolean {
  return (
    typeof err === "object" &&
    err !== null &&
    "code" in err &&
    typeof err.code === "string" &&
    RETRYABLE_CODES.has(err.code)
  );
}

// oxlint-disable-next-line typescript/no-explicit-any -- wraps both overloaded client methods
function retryWhenBusy<F extends (...args: any[]) => Promise<unknown>>(fn: F) {
  return (async (...args: Parameters<F>) => {
    for (let attempt = 1; ; attempt++) {
      try {
        return await fn(...args);
      } catch (err) {
        if (attempt === MAX_ATTEMPTS || !isBusy(err)) throw err;
        // 20 ms doubling to 1.28 s, about 2.5 s in total, jittered so files
        // refused by the same checkpoint do not all come back at once.
        const delay = BASE_DELAY_MS * 2 ** (attempt - 1);
        await new Promise((resolve) =>
          setTimeout(resolve, delay * (0.5 + Math.random())),
        );
      }
    }
  }) as F;
}

const client = db.$client as typeof db.$client & { [INSTALLED]?: true };

if (!client[INSTALLED]) {
  client[INSTALLED] = true;
  client.execute = retryWhenBusy(client.execute.bind(client));
  client.batch = retryWhenBusy(client.batch.bind(client));
}
