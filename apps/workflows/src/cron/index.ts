import { getLogger } from "@logtape/logtape";
import { monitorPeriodicitySchema } from "@openstatus/db/src/schema/constants";
import * as Sentry from "@sentry/node";
import { Effect, Schedule } from "effect";
import { Hono } from "hono";

import { env } from "../env";
import type { Env } from "../index";
import { reportBackgroundError, runSentryCron } from "../lib/sentry";
import { isCheckerPublisherConfigured, sendCheckerTasks } from "./checker";
import { sendFollowUpEmails } from "./emails";
import {
  LaunchMonitorWorkflow,
  Step3Days,
  Step14Days,
  StepPaused,
  workflowStepSchema,
} from "./monitor";
import { handleOAuthPruneCron } from "./oauth-prune";
import { handleOutboxDrainCron, handleOutboxRetentionCron } from "./outbox";
import { handlePrivateLocationHealthCron } from "./private-location-health";
import { handleStatusDriftCron } from "./status-drift";
import {
  handleUptimeBackfillBuckets,
  handleUptimeFreezeCron,
  handleUptimeRefreeze,
} from "./uptime-freeze";

const logger = getLogger(["workflow"]);
const app = new Hono<Env>({ strict: false });

const inFlightCheckerDispatches = new Set<Promise<unknown>>();

function trackCheckerDispatch<T>(promise: Promise<T>): Promise<T> {
  const tracked = promise.finally(() => {
    inFlightCheckerDispatches.delete(tracked);
  });
  inFlightCheckerDispatches.add(tracked);
  return tracked;
}

export async function drainCheckerDispatches(graceMs: number): Promise<void> {
  if (inFlightCheckerDispatches.size === 0) return;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const grace = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, graceMs);
  });
  await Promise.race([
    Promise.allSettled(inFlightCheckerDispatches).then(() => undefined),
    grace,
  ]);
  if (timer !== undefined) clearTimeout(timer);
}

async function safeSentryCall(fn: () => Promise<void>): Promise<void> {
  try {
    await fn();
  } catch (err) {
    logger.warn("Sentry check-in failed", {
      error_message: err instanceof Error ? err.message : String(err),
    });
  }
}

app.use("*", async (c, next) => {
  if (c.req.header("authorization") !== env().CRON_SECRET) {
    return c.text("Unauthorized", 401);
  }

  return next();
});

app.get("/checker/:period", async (c) => {
  const period = c.req.param("period");

  const schema = monitorPeriodicitySchema.safeParse(period);

  if (!schema.success) {
    return c.json({ error: schema.error.issues?.[0].message }, 400);
  }
  const periodicity = schema.data;

  if (!isCheckerPublisherConfigured()) {
    logger.warn("GCP Pub/Sub not configured - skipping checker tasks", {
      periodicity,
    });
    if (env().SENTRY_DSN) {
      void safeSentryCall(() =>
        reportBackgroundError(
          `sendCheckerTasks for ${periodicity} skipped: GCP Pub/Sub not configured`,
        ),
      );
    }
    return c.json({ success: periodicity, skipped: true }, 200);
  }

  const { cronCompleted, cronFailed } = runSentryCron(periodicity);

  // Background chain: must not capture `c` or anything derived from it
  // (e.g. via getSentry(c)). The handler returns 200 before this resolves, and
  // a captured per-request Sentry hub stays pinned across retries — see
  // apps/workflows/plan.md.
  void trackCheckerDispatch(
    Effect.runPromise(
      Effect.tryPromise({
        try: () => sendCheckerTasks(periodicity),
        // Surface `cause` — DrizzleQueryError stringifies to "Failed query: …"
        // without the underlying libSQL reason, so callers see no hint of *why*
        // the query failed unless we flatten the cause into the message.
        catch: (e) => {
          const causeMessage =
            e instanceof Error && e.cause instanceof Error
              ? `\nCause: ${e.cause.message}`
              : "";
          return new Error(
            `Error in /checker/${periodicity} cron: ${e}${causeMessage}`,
            { cause: e },
          );
        },
      }).pipe(
        Effect.retry({
          times: 3,
          schedule: Schedule.exponential("1000 millis"),
        }),
        Effect.tap((result) =>
          Effect.promise(async () => {
            if (result.invalid > 0) {
              await safeSentryCall(() =>
                reportBackgroundError(
                  `sendCheckerTasks for ${periodicity} skipped ${result.invalid} invalid monitor rows`,
                ),
              );
            }
            if (result.held > 0) {
              await safeSentryCall(() =>
                reportBackgroundError(
                  `sendCheckerTasks for ${periodicity} held ${result.held} monitors: their environment variables could not be read`,
                ),
              );
            }
            if (result.failed > 0) {
              await safeSentryCall(() =>
                reportBackgroundError(
                  `sendCheckerTasks for ${periodicity} ended with ${result.failed} failed tasks (${result.success} succeeded)`,
                ),
              );
            }
            if (result.failed > 0 && result.success === 0) {
              await safeSentryCall(cronFailed);
            } else {
              await safeSentryCall(cronCompleted);
            }
          }),
        ),
        Effect.catch((e) =>
          Effect.promise(async () => {
            console.error(e);
            await safeSentryCall(() => reportBackgroundError(e.message));
            await safeSentryCall(cronFailed);
          }),
        ),
      ),
    ),
  );
  return c.json({ success: periodicity }, 200);
});

app.get("/oauth-prune", async (c) => {
  return handleOAuthPruneCron(c);
});

app.get("/uptime-freeze", async (c) => {
  return handleUptimeFreezeCron(c);
});

app.get("/uptime-freeze/refreeze", async (c) => {
  return handleUptimeRefreeze(c);
});

app.get("/uptime-freeze/backfill-buckets", async (c) => {
  return handleUptimeBackfillBuckets(c);
});

app.get("/private-location-health", async (c) => {
  return handlePrivateLocationHealthCron(c);
});

app.get("/emails/follow-up", async (c) => {
  const { cronCompleted, cronFailed } = runSentryCron("emails-follow-up");

  try {
    await sendFollowUpEmails();
    void cronCompleted();
    return c.json({ success: true }, 200);
  } catch (e) {
    const errorName = e instanceof Error ? e.name : typeof e;
    void reportBackgroundError(`emails-follow-up failed: ${errorName}`);
    void cronFailed();
    return c.text("Internal Server Error", 500);
  }
});

app.get("/monitors", async (c) => {
  await LaunchMonitorWorkflow();
  return c.json({ success: true }, 200);
});

app.get("/monitors/:step", async (c) => {
  const step = c.req.param("step");
  const schema = workflowStepSchema.safeParse(step);

  const userId = c.req.query("userId");
  const initialRun = c.req.query("initialRun");
  if (!schema.success) {
    return c.json({ error: schema.error.issues?.[0].message }, 400);
  }

  if (!userId) {
    Sentry.captureMessage("userId is missing in /monitors/:step cron", "error");
    return c.json({ error: "userId is required" }, 400);
  }
  if (!initialRun) {
    Sentry.captureMessage(
      "initalRun is missing in /monitors/:step cron",
      "error",
    );
    return c.json({ error: "initialRun is required" }, 400);
  }

  switch (schema.data) {
    case "14days":
      await Step14Days(Number(userId), Number(initialRun));
      break;
    case "3days":
      await Step3Days(Number(userId), Number(initialRun));
      break;
    case "paused":
      await StepPaused(Number(userId), Number(initialRun));
      break;
    default:
      throw new Error("Invalid step");
  }

  return c.json({ success: true }, 200);
});

app.get("/outbox/drain", async (c) => {
  const summary = await handleOutboxDrainCron();
  return c.json({ success: true, ...summary }, 200);
});

app.get("/outbox/retention", async (c) => {
  const summary = await handleOutboxRetentionCron();
  return c.json({ success: true, ...summary }, 200);
});

app.get("/status-drift", async (c) => {
  const result = await handleStatusDriftCron();
  const event = c.get("event");
  if (event) event.status_drift = result;
  return c.json({ success: true, ...result }, 200);
});

export { app as cronRouter };
