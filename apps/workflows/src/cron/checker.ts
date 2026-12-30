import { PubSub, type Topic } from "@google-cloud/pubsub";
import { getLogger } from "@logtape/logtape";
import { selectMonitorStatusSchema } from "@openstatus/db/src/schema";
import { loadVariablesForDispatch } from "@openstatus/services/environment-variable";
import {
  countPausedMonitors,
  listMonitorRegionStatuses,
  listMonitorsToCheck,
} from "@openstatus/services/monitor";
import {
  monitorHasVariable,
  resolveCheckerMonitorForDispatch,
} from "@openstatus/utils";
import type { z } from "zod";

import { env } from "../env";
import { db as defaultDb } from "../lib/db";
import {
  type CheckerPublisher,
  type DispatchMonitor,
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
        // No flowControlOptions: plain publishMessage ignores them (only
        // topic.flowControlled() applies them). publishCheckerTasks bounds the
        // in-flight publishes instead.
        topic = pubsub.topic(name, {
          batching: { maxMessages: 1000, maxMilliseconds: 10 },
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
  /** Monitors with a placeholder not published because their variables could not be read; neither success nor failed. */
  held: number;
  skipped: boolean;
};

export type SendCheckerTasksDeps = {
  db?: typeof defaultDb;
  publisher?: CheckerPublisher | null;
  publishConcurrency?: number;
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
    return { success: 0, failed: 0, invalid: 0, held: 0, skipped: true };
  }

  const db = deps.db ?? defaultDb;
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
  const emitDispatch = async (
    success: number,
    failed: number,
    variables = { urlRefused: 0, lookupFailed: 0 },
  ) =>
    otelLogger.info("checker_dispatch", {
      periodicity,
      monitor_count: rawMonitors.length,
      invalid_count: invalidCount,
      variable_url_refused_count: variables.urlRefused,
      variable_lookup_failed_count: variables.lookupFailed,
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
    return {
      success: 0,
      failed: 0,
      invalid: invalidCount,
      held: 0,
      skipped: false,
    };
  }

  // Every read happens before the first publish. The route retries a thrown
  // dispatch from scratch, and a Pub/Sub message cannot be unsent, so nothing
  // past this point may throw: a mid-dispatch failure would publish the
  // monitors already sent a second time. `listMonitorRegionStatuses` chunks
  // the ids itself to stay under SQLite's variable limit.
  const rawStatuses = await listMonitorRegionStatuses({
    db,
    monitorIds: monitors.map((m) => m.id),
  });
  const variableWorkspaceIds = new Set<number>();
  for (const m of monitors) {
    if (m.workspaceId !== null && monitorHasVariable(m)) {
      variableWorkspaceIds.add(m.workspaceId);
    }
  }
  // Unlike the status read, a failed variable read only holds the monitors
  // that need it: the rest of the tick must still go out.
  let variablesByWorkspace: Map<number, Record<string, string>> | null = null;
  let variableLookupError: string | null = null;
  if (variableWorkspaceIds.size > 0) {
    try {
      variablesByWorkspace = await loadVariablesForDispatch({
        db,
        workspaceIds: [...variableWorkspaceIds],
      });
    } catch (err) {
      variableLookupError = err instanceof Error ? err.message : String(err);
    }
  }

  const statusMap = new Map<number, z.infer<typeof monitorStatusRowSchema>[]>();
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

  let held = 0;
  let urlRefused = 0;
  const dispatchMonitors: DispatchMonitor[] = [];
  for (const m of monitors) {
    const workspaceId = m.workspaceId;
    if (workspaceId === null || !monitorHasVariable(m)) {
      dispatchMonitors.push(m);
      continue;
    }
    // unresolved, it would probe the literal `{{KEY}}` and page the customer
    if (variableLookupError !== null) {
      held++;
      continue;
    }
    const { monitor, refusedUrl } = resolveCheckerMonitorForDispatch(
      m,
      variablesByWorkspace?.get(workspaceId),
    );
    if (refusedUrl) {
      urlRefused++;
      logger.warn(
        "Environment variables point a monitor's url at a refused target",
        {
          monitor_id: m.id,
          workspace_id: m.workspaceId,
        },
      );
    }
    dispatchMonitors.push(monitor);
  }
  if (variableLookupError !== null) {
    logger.error(
      "Failed to load environment variables, held the monitors that use them",
      {
        periodicity,
        error_message: variableLookupError,
        workspace_count: variableWorkspaceIds.size,
        held_count: held,
        dispatched_monitor_count: dispatchMonitors.length,
      },
    );
  }

  const taskInputs = buildTaskInputs({
    monitors: dispatchMonitors,
    statusesByMonitor: statusMap,
    periodicity,
    timestamp,
  });

  // One stream for the whole tick: chunking here would drain the pipeline at
  // every chunk boundary and leave the client's batches half empty.
  const { success, failed, failedByRegion, errors } = await publishCheckerTasks(
    taskInputs,
    periodicity,
    activePublisher,
    {
      concurrency: deps.publishConcurrency,
    },
  );

  if (failed > 0) {
    logger.error("Pub/Sub publish failed", {
      periodicity,
      failed_by_region: failedByRegion,
      error_message: errors[0],
      errors,
    });
  }

  await emitDispatch(success, failed, { urlRefused, lookupFailed: held });
  logger.info("Completed cron job", {
    periodicity,
    total_tasks: taskInputs.length,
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

  return { success, failed, invalid: invalidCount, held, skipped: false };
}
