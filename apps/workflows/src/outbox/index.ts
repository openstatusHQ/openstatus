import { getLogger } from "@logtape/logtape";
import {
  type LaneConfig,
  type Outbox,
  type OutboxDb,
  type OutboxLogger,
  createOutbox,
} from "@openstatus/outbox";

const logtape = getLogger(["workflow", "outbox"]);

const logger: OutboxLogger = {
  info: (message, properties) => logtape.info(message, properties),
  warn: (message, properties) => logtape.warn(message, properties),
  error: (message, properties) => logtape.error(message, properties),
};

export type Lane = "alerts" | "fanout" | "subscribers" | "hooks";
export type WorkflowsOutbox = Outbox<Lane>;

/**
 * `fanout` is the only lane that polls: its rows are written by mutations
 * outside workflows. Rows for the other lanes are written inside workflows,
 * which wakes them in process.
 */
export const LANES = {
  alerts: { batch: 20, concurrency: 5 },
  fanout: { batch: 5, concurrency: 5, pollMs: 5_000 },
  subscribers: { batch: 100, concurrency: 2 },
  hooks: { batch: 50, concurrency: 10 },
} satisfies Record<Lane, LaneConfig>;

/**
 * SIGTERM budget inside Fly's `kill_timeout` (25 s in fly.toml): requests in
 * flight first, then the drains, with room left to release leases and flush logs.
 */
export const HTTP_CLOSE_GRACE_MS = 5_000;
export const OUTBOX_STOP_GRACE_MS = 15_000;

let instance: WorkflowsOutbox | null = null;

/**
 * Takes the client as an argument so importing this module opens no connection.
 * No handlers are attached yet, so the instance makes no queries.
 */
export function initOutbox(db: OutboxDb): WorkflowsOutbox {
  if (instance) return instance;
  instance = createOutbox<Lane>({ db, lanes: LANES, logger });
  return instance;
}

/** The instance `serve.ts` built, or null outside the server (tests, scripts). */
export function getOutbox(): WorkflowsOutbox | null {
  return instance;
}
