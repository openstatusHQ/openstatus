// Vitest setup file (`database: true` in @openstatus/test-utils/vitest): sqld
// refuses a statement with SQLITE_BUSY instead of queueing it. A refused
// statement was not applied, so `execute` and `batch` are sent again.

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
        // Jittered so files refused together do not all come back at once.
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
