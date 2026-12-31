import { setTimeout as sleep } from "node:timers/promises";

import { getLogger } from "@logtape/logtape";
import { db } from "@openstatus/db";
import type { Probe } from "@openstatus/health";
import { flyServer } from "@openstatus/health-fly";
import { healthRoute } from "@openstatus/health-hono";
import { tinybirdProbe } from "@openstatus/health-tinybird";
import { type LibsqlLikeClient, tursoProbe } from "@openstatus/health-turso";
import { unkeyProbe } from "@openstatus/health-unkey";
import { upstashProbe } from "@openstatus/health-upstash";
import {
  isRetryableDbError,
  isTransientNetworkError,
  isTransientServerError,
} from "@openstatus/services";
import { TINYBIRD_DEFAULT_URL, isTinybirdNoop } from "@openstatus/tinybird";
import type { RequestIdVariables } from "hono/request-id";

import { env } from "@/env";

/** Stays under Fly's 5s `[[http_service.checks]]` timeout in `apps/server/fly.toml`. */
export const HEALTH_DEADLINE_MS = 4_000;

/**
 * Short enough that checker retries (~0.25s–1.8s backoff) run a fresh probe
 * instead of hitting a cached failure, while still throttling sequential
 * callers when `/ping` is `degraded` or fast-failing.
 */
export const HEALTH_CACHE_FAILURES_MS = 250;

export const TURSO_RETRY_DELAY_MS = 50;

const MAX_ERROR_CAUSE_DEPTH = 5;

const logger = getLogger("api-server");
const otelLogger = getLogger("api-server-otel");

export type ProbeLogFn = (
  level: "warn" | "error",
  message: string,
  fields: Record<string, unknown>,
) => void;

const defaultProbeLog: ProbeLogFn = (level, message, fields) => {
  logger[level](message, fields);
  otelLogger[level](message, fields);
};

function isTransientTursoError(err: unknown): boolean {
  return (
    isRetryableDbError(err) ||
    isTransientServerError(err) ||
    isTransientNetworkError(err)
  );
}

function describeError(
  err: unknown,
  seen: WeakSet<object> = new WeakSet(),
  depth = 0,
): Record<string, unknown> {
  if (err === null || typeof err !== "object") {
    return { message: String(err) };
  }
  if (seen.has(err)) {
    return { message: "[Circular]" };
  }
  seen.add(err);

  const info: Record<string, unknown> = {};
  if (err instanceof Error) {
    info.name = err.name;
    info.message = err.message;
  }
  if ("code" in err && typeof err.code === "string") {
    info.code = err.code;
  }
  if ("status" in err && typeof err.status === "number") {
    info.status = err.status;
  }
  if (
    !(err instanceof Error) &&
    "message" in err &&
    typeof err.message === "string"
  ) {
    info.message = err.message;
  }
  if (!(err instanceof Error) && Object.keys(info).length === 0) {
    info.message = String(err);
  }
  if (
    depth < MAX_ERROR_CAUSE_DEPTH &&
    "cause" in err &&
    err.cause !== undefined &&
    err.cause !== err
  ) {
    info.cause = describeError(err.cause, seen, depth + 1);
  }
  return info;
}

function withProbeLogging(probe: Probe, log: ProbeLogFn): Probe {
  return {
    ...probe,
    run: async (signal, ctx) => {
      try {
        return await probe.run(signal, ctx);
      } catch (err) {
        log("error", "Health probe failed", {
          probe: ctx.name,
          critical: ctx.critical,
          region: env.FLY_REGION,
          error: describeError(err),
        });
        throw err;
      }
    },
  };
}

function withTransientRetry(
  probe: Probe,
  options: { delayMs: number; log: ProbeLogFn },
): Probe {
  return {
    ...probe,
    run: async (signal, ctx) => {
      try {
        return await probe.run(signal, ctx);
      } catch (err) {
        if (signal.aborted || !isTransientTursoError(err)) {
          throw err;
        }
        options.log("warn", "Health probe failed transiently; retrying", {
          probe: ctx.name,
          critical: ctx.critical,
          region: env.FLY_REGION,
          attempt: 1,
          error: describeError(err),
        });
        try {
          await sleep(options.delayMs, undefined, { signal });
        } catch (sleepErr) {
          // If the probe deadline fired during backoff, rethrow the original
          // transient error so logs retain the real cause instead of AbortError.
          if (signal.aborted) {
            throw err;
          }
          throw sleepErr;
        }
        return await probe.run(signal, ctx);
      }
    },
  };
}

function defaultExtraProbes(): Probe[] {
  return [
    tinybirdProbe({
      baseUrl: env.TINYBIRD_URL || TINYBIRD_DEFAULT_URL,
      skip: () => isTinybirdNoop(env.TINYBIRD_NOOP),
    }),
    unkeyProbe(),
    // Probe factories reject an empty url at construction; a local `.env`
    // leaves Upstash blank.
    ...(env.UPSTASH_REDIS_REST_URL
      ? [
          upstashProbe({
            url: env.UPSTASH_REDIS_REST_URL,
            token: env.UPSTASH_REDIS_REST_TOKEN,
          }),
        ]
      : []),
  ];
}

export interface CreatePingRouteOptions {
  dbClient?: LibsqlLikeClient;
  extraProbes?: readonly Probe[];
  deadlineMs?: number;
  cacheMs?: number;
  cacheFailuresMs?: number;
  tursoRetryDelayMs?: number;
  log?: ProbeLogFn;
}

// Kept at `/ping`: Fly's http check, the Dockerfile healthcheck and the public
// openstatus monitor all poll it. `formatError` stays `"generic"` so internal
// error details are logged (console + Axiom) rather than exposed publicly.
export function createPingRoute(options: CreatePingRouteOptions = {}) {
  const log = options.log ?? defaultProbeLog;
  const dbClient = options.dbClient ?? db.$client;
  const tursoRetryDelayMs = options.tursoRetryDelayMs ?? TURSO_RETRY_DELAY_MS;
  const extraProbes = options.extraProbes ?? defaultExtraProbes();

  return healthRoute<{ Variables: RequestIdVariables }>({
    path: "/ping",
    deadlineMs: options.deadlineMs ?? HEALTH_DEADLINE_MS,
    cacheMs: options.cacheMs,
    cacheFailuresMs: options.cacheFailuresMs ?? HEALTH_CACHE_FAILURES_MS,
    probes: [
      withProbeLogging(
        withTransientRetry(tursoProbe({ client: dbClient }), {
          delayMs: tursoRetryDelayMs,
          log,
        }),
        log,
      ),
      ...extraProbes.map((probe) => withProbeLogging(probe, log)),
    ],
    extend: (_report, c) => ({
      server: flyServer(),
      requestId: c.get("requestId"),
    }),
  });
}

export const pingRoute = createPingRoute();
