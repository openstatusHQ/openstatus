import { serve } from "@hono/node-server";
import { dispose, getLogger } from "@logtape/logtape";
import * as Sentry from "@sentry/node";

import { shutdownOutbox, startOutboxConsumer } from "./checker/outbox";
import { drainCheckerDispatches } from "./cron";
import { closeCheckerPublisher } from "./cron/checker";
import {
  drainScheduledTasks,
  startScheduler,
  stopScheduler,
} from "./cron/scheduler";
import { env } from "./env";
import { app } from "./index";

const { NODE_ENV, PORT } = env();

const logger = getLogger(["workflow"]);

logger.info("Starting server", {
  port: PORT,
  environment: NODE_ENV,
});

startOutboxConsumer();
startScheduler();

const server = serve({ fetch: app.fetch, port: PORT });

process.once("SIGTERM", () => {
  void (async () => {
    logger.info("SIGTERM received, releasing outbox claims");
    const httpClosed = new Promise<void>((resolve) =>
      server.close(() => resolve()),
    );
    await stopScheduler();
    const drainGraceMs = env().NOTIFICATION_TIMEOUT_MS + 5_000;
    const drainDeadline = Date.now() + drainGraceMs;
    // Same window shutdownOutbox gives in-flight sends, so both fit inside
    // Fly's kill_timeout with room left for Pub/Sub flush and OTLP log flush.
    await Promise.all([
      shutdownOutbox(),
      drainScheduledTasks(drainGraceMs),
      // A /cron/checker request still in its handler registers its dispatch
      // late, so wait for the server to close before taking the snapshot.
      // Same deadline as the others: a slow close eats into the grace.
      httpClosed.then(() =>
        drainCheckerDispatches(Math.max(0, drainDeadline - Date.now())),
      ),
    ]);
    await Promise.allSettled([closeCheckerPublisher(), Sentry.flush(2_000)]);
    await dispose();
    process.exit(0);
  })();
});
