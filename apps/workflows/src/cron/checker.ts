import { PubSub, type Topic } from "@google-cloud/pubsub";
import { getLogger } from "@logtape/logtape";
import { selectMonitorStatusSchema } from "@openstatus/db/src/schema";
import type { Region } from "@openstatus/db/src/schema/constants";
import {
  countPausedMonitors,
  listMonitorRegionStatuses,
  listMonitorsToCheck,
} from "@openstatus/services/monitor";
import type { z } from "zod";

import { env } from "../env";
import { db as defaultDb } from "../lib/db";
import {
  type CheckerPublisher,
  type Periodicity,
  buildTaskInputs,
  parseDispatchMonitors,
  publishCheckerTasks,
} from "./checker-payload";

export const isAuthorizedDomain = (url: string) => {
  return url.includes(env().SITE_URL);
};

const logger = getLogger("workflow");
const otelLogger = getLogger(["workflow-otel"]);

const DEFAULT_DISPATCH_CHUNK_SIZE = 250;
const MAX_UNIQUE_ERRORS = 20;

const monitorStatusRowSchema = selectMonitorStatusSchema.pick({
  monitorId: true,
  region: true,
  status: true,
});

/**
 * Check if GCP Pub/Sub is properly configured.
 * Returns false if credentials are missing or set to placeholder values.
 */
function isGcpConfigured(): boolean {
  const projectId = env().GCP_PROJECT_ID;
  const location = env().GCP_LOCATION;
  const clientEmail = env().GCP_CLIENT_EMAIL;
  const privateKey = env().GCP_PRIVATE_KEY;

  return (
    projectId !== "" &&
    projectId !== "your-value" &&
    location !== "" &&
    location !== "your-value" &&
    clientEmail !== "" &&
    clientEmail !== "your-value" &&
    privateKey !== "" &&
    privateKey !== "your-value"
  );
}

type ManagedPublisher = CheckerPublisher & {
  close: () => Promise<void>;
};

// Only initialize the Pub/Sub publisher if GCP credentials are properly configured
// This allows self-hosted deployments to run without GCP Pub/Sub
let publisher: ManagedPublisher | null = null;

if (isGcpConfigured()) {
  const options = {
    projectId: env().GCP_PROJECT_ID,
    credentials: {
      client_email: env().GCP_CLIENT_EMAIL,
      private_key: env().GCP_PRIVATE_KEY.replaceAll("\\n", "\n"),
    },
  };
  publisher = createPublisher(new PubSub(options));
}

export function createPublisher(pubsub: PubSub): ManagedPublisher {
  const topics = new Map<string, Topic>();
  let closed = false;
  return {
    publish: (name, data, attributes) => {
      let topic = topics.get(name);
      if (!topic) {
        topic = pubsub.topic(name, {
          batching: { maxMessages: 1000, maxMilliseconds: 10 },
          flowControlOptions: {
            maxOutstandingMessages: 2000,
            maxOutstandingBytes: 16 * 1024 * 1024,
          },
        });
        topics.set(name, topic);
      }
      return topic.publishMessage({ data, attributes });
    },
    close: async () => {
      if (closed) return;
      closed = true;
      await Promise.allSettled([...topics.values()].map((t) => t.flush()));
      await pubsub.close();
    },
  };
}

export function isCheckerPublisherConfigured(): boolean {
  return publisher !== null;
}

export async function closeCheckerPublisher(): Promise<void> {
  if (!publisher) return;
  await publisher.close();
}

export type SendCheckerTasksResult = {
  success: number;
  failed: number;
  invalid: number;
  skipped: boolean;
};

export type SendCheckerTasksDeps = {
  db?: typeof defaultDb;
  publisher?: CheckerPublisher | null;
  chunkSize?: number;
  now?: number;
};

export async function sendCheckerTasks(
  periodicity: Periodicity,
  deps: SendCheckerTasksDeps = {},
): Promise<SendCheckerTasksResult> {
  const activePublisher =
    deps.publisher !== undefined ? deps.publisher : publisher;

  // If GCP is not configured, skip task creation
  if (!activePublisher) {
    logger.warn("GCP Pub/Sub not configured - skipping checker tasks", {
      periodicity,
    });
    otelLogger.info("checker_dispatch", {
      periodicity,
      skipped: true,
      reason: "gcp_not_configured",
      duration_ms: 0,
    });
    return { success: 0, failed: 0, invalid: 0, skipped: true };
  }

  const db = deps.db ?? defaultDb;
  const chunkSize = Math.max(1, deps.chunkSize ?? DEFAULT_DISPATCH_CHUNK_SIZE);
  const timestamp = deps.now ?? Date.now();

  const rawMonitors = await listMonitorsToCheck({ db, periodicity });

  logger.info("Starting cron job", {
    periodicity,
    monitor_count: rawMonitors.length,
  });

  const { monitors, invalidCount } = parseDispatchMonitors(rawMonitors);
  if (rawMonitors.length > 0 && monitors.length === 0) {
    throw new Error(
      "Error while fetching the monitors: all monitor rows failed validation",
    );
  }

  // the dispatch runs after its request returned, so this is its only line in Axiom
  const emitDispatch = async (success: number, failed: number) =>
    otelLogger.info("checker_dispatch", {
      periodicity,
      monitor_count: rawMonitors.length,
      invalid_count: invalidCount,
      // a count that fails must not fail a dispatch that already went out
      paused_count: await countPausedMonitors({
        db,
        periodicity,
        now: new Date(timestamp),
      }).catch(() => null),
      success_count: success,
      failed_count: failed,
      duration_ms: Date.now() - timestamp,
    });

  if (monitors.length === 0) {
    logger.info("No monitors to check", { periodicity });
    // all paused must not look like a cron that never ran
    await emitDispatch(0, 0);
    return { success: 0, failed: 0, invalid: invalidCount, skipped: false };
  }

  let totalTasks = 0;
  let success = 0;
  let failed = 0;
  const failedByRegion: Partial<Record<Region, number>> = {};
  const uniqueErrors = new Set<string>();

  for (let i = 0; i < monitors.length; i += chunkSize) {
    const chunk = monitors.slice(i, i + chunkSize);
    const monitorIds = chunk.map((m) => m.id);
    const rawStatuses = await listMonitorRegionStatuses({ db, monitorIds });

    const statusMap = new Map<
      number,
      z.infer<typeof monitorStatusRowSchema>[]
    >();
    for (const raw of rawStatuses) {
      const parsed = monitorStatusRowSchema.safeParse(raw);
      if (!parsed.success) {
        logger.error("Failed to parse monitor status row", {
          monitor_id: raw.monitorId,
          error_message: parsed.error.message,
        });
        continue;
      }
      const list = statusMap.get(parsed.data.monitorId) ?? [];
      list.push(parsed.data);
      statusMap.set(parsed.data.monitorId, list);
    }

    const taskInputs = buildTaskInputs({
      monitors: chunk,
      statusesByMonitor: statusMap,
      periodicity,
      timestamp,
    });
    totalTasks += taskInputs.length;

    const chunkResult = await publishCheckerTasks(
      taskInputs,
      periodicity,
      activePublisher,
    );
    success += chunkResult.success;
    failed += chunkResult.failed;
    for (const [region, count] of Object.entries(chunkResult.failedByRegion)) {
      const r = region as Region;
      failedByRegion[r] = (failedByRegion[r] ?? 0) + (count ?? 0);
    }
    for (const err of chunkResult.errors) {
      if (uniqueErrors.size >= MAX_UNIQUE_ERRORS) break;
      uniqueErrors.add(err);
    }
  }

  if (failed > 0) {
    const errors = [...uniqueErrors];
    logger.error("Pub/Sub publish failed", {
      periodicity,
      failed_by_region: failedByRegion,
      error_message: errors[0],
      errors,
    });
  }

  await emitDispatch(success, failed);
  logger.info("Completed cron job", {
    periodicity,
    total_tasks: totalTasks,
    success_count: success,
    failed_count: failed,
    duration_ms: Date.now() - timestamp,
  });
  if (failed > 0) {
    logger.error("Cron job had failures", {
      periodicity,
      failed_count: failed,
      success_count: success,
    });
  }

  return { success, failed, invalid: invalidCount, skipped: false };
}
