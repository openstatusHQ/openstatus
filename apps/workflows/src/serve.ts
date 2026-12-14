import { serve } from "@hono/node-server";
import { dispose, getLogger } from "@logtape/logtape";

import { shutdownOutbox, startOutboxConsumer } from "./checker/outbox";
import {
  drainScheduledTasks,
  startScheduler,
  stopScheduler,
} from "./cron/scheduler";
import { env } from "./env";
import { app } from "./index";
import { primaryDb } from "./lib/db";
import {
  HTTP_CLOSE_GRACE_MS,
  OUTBOX_STOP_GRACE_MS,
  initOutbox,
} from "./outbox";

const { NODE_ENV, PORT } = env();

const logger = getLogger(["workflow"]);

logger.info("Starting server", {
  port: PORT,
  environment: NODE_ENV,
});

startOutboxConsumer();
const outbox = initOutbox(primaryDb);
outbox.start();
startScheduler();

const server = serve({ fetch: app.fetch, port: PORT });

process.once("SIGTERM", () => {
  void (async () => {
    try {
      logger.info("SIGTERM received, releasing outbox claims");
      const httpClosed = new Promise<void>((resolve) =>
        server.close(() => resolve()),
      );
      await stopScheduler();
      // Requests in flight finish first, so none enqueues after the drains
      // below. Bounded: a hung request must not eat the kill timeout.
      await Promise.race([
        httpClosed,
        new Promise<void>((resolve) =>
          setTimeout(resolve, HTTP_CLOSE_GRACE_MS).unref(),
        ),
      ]);
      // The generic outbox's grace fits inside Fly's kill timeout; a send still
      // in flight at the kill keeps its lease and the peer retries it, which is
      // safe because the fan-out is idempotent and deliveries carry keys.
      const stopped = await Promise.allSettled([
        shutdownOutbox(),
        outbox.stop(OUTBOX_STOP_GRACE_MS),
        // Capped: a raised NOTIFICATION_TIMEOUT_MS must not outlast the kill.
        drainScheduledTasks(
          Math.min(env().NOTIFICATION_TIMEOUT_MS + 5_000, OUTBOX_STOP_GRACE_MS),
        ),
      ]);
      for (const result of stopped) {
        if (result.status === "rejected") {
          logger.error("Shutdown step failed", {
            error_message:
              result.reason instanceof Error
                ? result.reason.message
                : String(result.reason),
          });
        }
      }
    } catch (error) {
      logger.error("Shutdown failed", {
        error_message: error instanceof Error ? error.message : String(error),
      });
    } finally {
      // Whatever failed above, flush the logs and exit.
      await dispose().catch(() => {});
      process.exit(0);
    }
  })();
});
