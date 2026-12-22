import { emailDataSchema } from "@openstatus/db/src/schema";
import { EmailClient } from "@openstatus/emails/src/client";
import type {
  EscalationNotificationContext,
  NotificationContext,
} from "@openstatus/notification-base";
import { getRegionInfo } from "@openstatus/regions";
import { incrWithTtl, redis } from "@openstatus/upstash";

import { env } from "../env";

// A heartbeat is pinged from wherever the job runs, so it has no region to show.
function regionFields({
  monitor,
  regions,
}: Pick<NotificationContext, "monitor" | "regions">) {
  if (monitor.jobType === "heartbeat") return {};
  // Convert regions array to single region for backwards compatibility
  const region = regions?.[0];
  return {
    region: region
      ? getRegionInfo(region, { location: region }).location
      : "N/A",
    affectedRegions: regions?.length,
    totalRegions: monitor.regions?.length,
  };
}

export const sendAlert = async ({
  monitor,
  notification,
  statusCode,
  message,
  cronTimestamp,
  latency,
  regions,
  incident,
}: NotificationContext) => {
  const emailClient = new EmailClient({ apiKey: env.RESEND_API_KEY });

  const config = emailDataSchema.safeParse(JSON.parse(notification.data));

  if (!config.success) return;

  await emailClient.sendMonitorAlert({
    monitorId: monitor.id,
    name: monitor.name,
    type: "alert",
    method:
      monitor.jobType === "http" ? (monitor.method ?? undefined) : undefined,
    degradedAfter: monitor.degradedAfter ?? undefined,
    firstSeen: incident?.startedAt?.toISOString(),
    to: config.data.email,
    // a heartbeat has no request; the dashboard link comes from monitorId
    url: monitor.jobType === "heartbeat" ? undefined : monitor.url,
    status: statusCode?.toString(),
    latency: latency ? `${latency} ms` : "N/A",
    ...regionFields({ monitor, regions }),
    timestamp: new Date(cronTimestamp).toISOString(),
    message,
  });
};

export const sendRecovery = async ({
  monitor,
  notification,
  statusCode,
  cronTimestamp,
  regions,
  latency,
  incident,
}: NotificationContext) => {
  const emailClient = new EmailClient({ apiKey: env.RESEND_API_KEY });

  const config = emailDataSchema.safeParse(JSON.parse(notification.data));

  if (!config.success) return;

  await emailClient.sendMonitorAlert({
    monitorId: monitor.id,
    name: monitor.name,
    type: "recovery",
    method:
      monitor.jobType === "http" ? (monitor.method ?? undefined) : undefined,
    degradedAfter: monitor.degradedAfter ?? undefined,
    firstSeen: incident?.startedAt?.toISOString(),
    to: config.data.email,
    url: monitor.jobType === "heartbeat" ? undefined : monitor.url,
    status: statusCode?.toString(),
    latency: latency ? `${latency} ms` : "N/A",
    ...regionFields({ monitor, regions }),
    timestamp: new Date(cronTimestamp).toISOString(),
  });
};

export const sendDegraded = async ({
  monitor,
  notification,
  statusCode,
  cronTimestamp,
  regions,
  latency,
  incident,
}: NotificationContext) => {
  const emailClient = new EmailClient({ apiKey: env.RESEND_API_KEY });

  const config = emailDataSchema.safeParse(JSON.parse(notification.data));

  if (!config.success) return;

  await emailClient.sendMonitorAlert({
    monitorId: monitor.id,
    name: monitor.name,
    type: "degraded",
    method:
      monitor.jobType === "http" ? (monitor.method ?? undefined) : undefined,
    degradedAfter: monitor.degradedAfter ?? undefined,
    firstSeen: incident?.startedAt?.toISOString(),
    to: config.data.email,
    url: monitor.jobType === "heartbeat" ? undefined : monitor.url,
    status: statusCode?.toString(),
    latency: latency ? `${latency} ms` : "N/A",
    ...regionFields({ monitor, regions }),
    timestamp: new Date(cronTimestamp).toISOString(),
  });
};

export const TEST_EMAIL_LIMIT = 10;
const TEST_EMAIL_WINDOW_SECONDS = 60 * 60;

/** A workspace sent more test emails than {@link TEST_EMAIL_LIMIT} this hour. */
export class TestEmailRateLimitError extends Error {
  constructor() {
    super(
      `Test emails are limited to ${TEST_EMAIL_LIMIT} per hour. Try again later.`,
    );
    this.name = "TestEmailRateLimitError";
  }
}

function redisConfigured() {
  return !!(process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL);
}

/**
 * Sends a sample alert to any address the caller types, from our own Resend
 * domain, so it is capped per workspace. Without a Redis URL (self-hosting,
 * where the Resend key is the host's own) there is no cap.
 */
export async function sendTest(
  { email, workspaceId }: { email: string; workspaceId: number },
  client: Pick<typeof redis, "eval"> | null = redisConfigured() ? redis : null,
) {
  if (client) {
    const [count] = await incrWithTtl(
      client,
      [`ratelimit:test-email:ws:${workspaceId}`],
      TEST_EMAIL_WINDOW_SECONDS,
    );
    if (count > TEST_EMAIL_LIMIT) throw new TestEmailRateLimitError();
  }

  const emailClient = new EmailClient({ apiKey: env.RESEND_API_KEY });
  await emailClient.sendMonitorAlert({
    type: "recovery",
    name: "openstatus test",
    to: email,
    latency: "1337 ms",
    timestamp: new Date().toISOString(),
    message:
      "This is a test notification. Your email channel is set up correctly.",
  });
}

export const sendEscalation = async (
  ctx: EscalationNotificationContext,
): Promise<void> => {
  const emailClient = new EmailClient({ apiKey: env.RESEND_API_KEY });
  const config = emailDataSchema.parse(JSON.parse(ctx.notification.data));

  await emailClient.sendEscalationAlert({
    to: config.email,
    runId: ctx.runId,
    nodeId: ctx.nodeId,
    pathName: ctx.pathName,
    stepLabel: ctx.stepLabel,
    title: ctx.title,
    summary: ctx.summary,
    message: ctx.message,
    severity: ctx.severity,
    urgency: ctx.urgency,
    triggeredAt: ctx.triggeredAt,
  });
};
