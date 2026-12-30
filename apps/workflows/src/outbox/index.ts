import { getLogger } from "@logtape/logtape";
import {
  type LaneConfig,
  type Outbox,
  type OutboxDb,
  type OutboxLogger,
  createOutbox,
} from "@openstatus/outbox";

import {
  attachAlertEventHandler,
  attachDomainReconnectHandler,
  attachEscalationHandlers,
  attachMonitorNotificationHandler,
  attachPageUpdateHandlers,
  attachWebhookHandlers,
} from "./handlers";

const logtape = getLogger(["workflow", "outbox"]);
// `workflow` drops info: the settle lines reach Axiom through this category
const otelLogger = getLogger(["workflow-otel"]);

const logger: OutboxLogger = {
  info: (message, properties) => otelLogger.info(message, properties),
  warn: (message, properties) => logtape.warn(message, properties),
  error: (message, properties) => logtape.error(message, properties),
};

export type Lane =
  | "alerts"
  | "fanout"
  | "subscribers"
  | "hooks"
  | "webhooks"
  | "ingest"
  | "escalations"
  | "escalation_deliveries"
  | "domains";
export type WorkflowsOutbox = Outbox<Lane>;

/**
 * `fanout`, `webhooks` and `ingest` poll: their rows are written outside
 * workflows, `ingest`'s by the alert ingest route in apps/server. `alerts` is
 * woken by the transition and polls as a backstop: its deadline is minutes,
 * and the minute drain waits for every lane. The fan-out
 * handler wakes `subscribers` (email) and `hooks` (webhook, Slack) in process
 * for the rows it writes. `webhooks` carries both the webhook-event fan-out and
 * the deliveries it writes, and POSTs to customer URLs like `hooks`.
 * `escalations` polls for step transitions and wakes `escalation_deliveries`
 * for immediate fan-out. `domains` polls slowly: its rows are written by the
 * Stripe webhook when a workspace resubscribes, and each is a call to Vercel.
 */
export const LANES = {
  alerts: { batch: 20, concurrency: 5, pollMs: 5_000 },
  fanout: { batch: 5, concurrency: 5, pollMs: 5_000 },
  subscribers: { batch: 100, concurrency: 2 },
  hooks: { batch: 50, concurrency: 10 },
  webhooks: { batch: 50, concurrency: 10, pollMs: 5_000 },
  ingest: { batch: 20, concurrency: 5, pollMs: 5_000 },
  escalations: { batch: 20, concurrency: 5, pollMs: 5_000 },
  escalation_deliveries: { batch: 50, concurrency: 10, pollMs: 5_000 },
  domains: { batch: 5, concurrency: 2, pollMs: 30_000 },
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
 * `checker/outbox.ts` still drains the alerts left in `notification_outbox`.
 */
export function initOutbox(db: OutboxDb): WorkflowsOutbox {
  if (instance) return instance;
  instance = createOutbox<Lane>({ db, lanes: LANES, logger });
  attachPageUpdateHandlers(instance);
  attachMonitorNotificationHandler(instance);
  attachWebhookHandlers(instance);
  attachAlertEventHandler(instance);
  attachEscalationHandlers(instance);
  attachDomainReconnectHandler(instance);
  return instance;
}

/** The instance `serve.ts` built, or null outside the server (tests, scripts). */
export function getOutbox(): WorkflowsOutbox | null {
  return instance;
}
