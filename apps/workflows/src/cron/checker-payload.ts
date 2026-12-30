import { getLogger } from "@logtape/logtape";
import {
  type MonitorStatus,
  selectMonitorSchema,
} from "@openstatus/db/src/schema";
import type {
  Region,
  monitorPeriodicitySchema,
} from "@openstatus/db/src/schema/constants";
import { regionDict } from "@openstatus/regions";
import {
  type CheckerPayload,
  buildCheckerPayload,
  regionResumeStatus,
} from "@openstatus/utils";
import { Effect } from "effect";
import type { z } from "zod";

const logger = getLogger("workflow");

export type Periodicity = z.infer<typeof monitorPeriodicitySchema>;

export const dispatchMonitorSchema = selectMonitorSchema.pick({
  id: true,
  workspaceId: true,
  jobType: true,
  status: true,
  regions: true,
  url: true,
  method: true,
  body: true,
  headers: true,
  timeout: true,
  degradedAfter: true,
  assertions: true,
  otelEndpoint: true,
  otelHeaders: true,
  retry: true,
  followRedirects: true,
  grpcService: true,
  grpcTls: true,
});

export type DispatchMonitor = z.infer<typeof dispatchMonitorSchema>;

export type TaskInput = {
  row: DispatchMonitor;
  timestamp: number;
  status: MonitorStatus;
  region: Region;
};

export function parseDispatchMonitors(rawRows: readonly unknown[]): {
  monitors: DispatchMonitor[];
  invalidCount: number;
} {
  const monitors: DispatchMonitor[] = [];
  let invalidCount = 0;

  for (const raw of rawRows) {
    const parsed = dispatchMonitorSchema.safeParse(raw);
    if (!parsed.success) {
      invalidCount++;
      const monitorId =
        raw && typeof raw === "object" && "id" in raw ? raw.id : undefined;
      logger.error("Failed to parse monitor row", {
        monitor_id: monitorId,
        error_message: parsed.error.message,
      });
      continue;
    }
    monitors.push(parsed.data);
  }

  return { monitors, invalidCount };
}

// timestamp needs to be in ms
export function buildCronCheckerPayload({
  row,
  timestamp,
  status,
}: Omit<TaskInput, "region">): CheckerPayload {
  return buildCheckerPayload({
    monitor: row,
    status,
    trigger: "cron",
    timestamp,
  });
}

/**
 * One task per monitor and region, carrying the status that region resumes from.
 * 30s monitors get a second task half a minute later, the scheduler ticks per minute.
 */
export function buildTaskInputs(args: {
  monitors: TaskInput["row"][];
  statusesByMonitor: Map<number, { region: string; status: MonitorStatus }[]>;
  periodicity: Periodicity;
  timestamp: number;
}): TaskInput[] {
  const { monitors, statusesByMonitor, periodicity, timestamp } = args;
  const inputs: TaskInput[] = [];
  for (const row of monitors) {
    const statuses = statusesByMonitor.get(row.id);
    const statusByRegion =
      statuses && statuses.length > 0
        ? new Map(statuses.map((s) => [s.region, s.status]))
        : null;
    for (const region of row.regions) {
      const info = regionDict[region as keyof typeof regionDict];
      if (!info) {
        logger.error(`Invalid region ${region}`);
        continue;
      }
      if (info.deprecated) {
        logger.error(`Deprecated region ${region}`);
        continue;
      }
      const status = regionResumeStatus(
        row.status,
        statusByRegion?.get(region),
      );
      inputs.push({ row, timestamp, status, region });
      if (periodicity === "30s") {
        inputs.push({ row, timestamp: timestamp + 30_000, status, region });
      }
    }
  }
  return inputs;
}

export function checkerTopic(region: Region, periodicity: Periodicity) {
  return periodicity === "30s" ? `checker-${region}-30s` : `checker-${region}`;
}

export type CheckerPublisher = {
  publish: (
    topic: string,
    data: Buffer,
    attributes: Record<string, string>,
  ) => Promise<string>;
};

export type PublishResult = {
  success: number;
  failed: number;
  failedByRegion: Partial<Record<Region, number>>;
  errors: string[];
};

// Each publishMessage resolves only once its batch RPC returns, so this caps
// how full the client's batches (up to 1000 per topic) can get, split across
// every regional topic. At 250 a 6-region tick sent ~42-message batches and
// took 20x longer; 5000 keeps batches near full while bounding memory (in-flight
// messages share their payload Buffer across regions).
const DEFAULT_PUBLISH_CONCURRENCY = 5000;
const MAX_UNIQUE_ERRORS = 20;

export async function publishCheckerTasks(
  inputs: TaskInput[],
  periodicity: Periodicity,
  publisher: CheckerPublisher,
  options?: { concurrency?: number },
): Promise<PublishResult> {
  const result: PublishResult = {
    success: 0,
    failed: 0,
    failedByRegion: {},
    errors: [],
  };
  if (inputs.length === 0) return result;

  const uniqueErrors = new Set<string>();
  const payloadBuffers = new Map<string, Buffer | Error>();
  const concurrency = Math.max(
    1,
    options?.concurrency ?? DEFAULT_PUBLISH_CONCURRENCY,
  );

  // buildTaskInputs emits each monitor's tasks back to back and forEach starts
  // them in order, so the cache only needs the current monitor. Clearing it on
  // change keeps memory flat across a whole tick (at worst a cache miss).
  let cachedMonitorId: number | undefined;
  const getPayloadBuffer = (input: TaskInput): Buffer | Error => {
    if (input.row.id !== cachedMonitorId) {
      payloadBuffers.clear();
      cachedMonitorId = input.row.id;
    }
    const key = `${input.status}:${input.timestamp}`;
    const cached = payloadBuffers.get(key);
    if (cached) return cached;
    try {
      const buf = Buffer.from(JSON.stringify(buildCronCheckerPayload(input)));
      payloadBuffers.set(key, buf);
      return buf;
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      payloadBuffers.set(key, error);
      return error;
    }
  };

  const recordFailure = (region: Region, message: string) => {
    result.failed++;
    result.failedByRegion[region] = (result.failedByRegion[region] ?? 0) + 1;
    if (uniqueErrors.size < MAX_UNIQUE_ERRORS) {
      uniqueErrors.add(message);
    }
  };

  await Effect.runPromise(
    Effect.forEach(
      inputs,
      (input) => {
        const payload = getPayloadBuffer(input);
        if (payload instanceof Error) {
          recordFailure(input.region, payload.message);
          return Effect.void;
        }
        return Effect.tryPromise({
          try: () =>
            publisher.publish(
              checkerTopic(input.region, periodicity),
              payload,
              {
                jobType: input.row.jobType,
                periodicity,
                monitorId: String(input.row.id),
                region: input.region,
              },
            ),
          catch: (err) => (err instanceof Error ? err : new Error(String(err))),
          // No retry here, unlike the Cloud Tasks path: there a retried task
          // dedupes on its name (ALREADY_EXISTS), but every publishMessage is
          // a new message. The client already retries the batch RPC itself, so
          // a rejection here is final and counts as a missed check.
        }).pipe(
          Effect.match({
            onSuccess: () => {
              result.success++;
            },
            onFailure: (err) => {
              recordFailure(input.region, err.message);
            },
          }),
        );
      },
      { concurrency, discard: true },
    ),
  );

  result.errors = [...uniqueErrors];
  return result;
}
