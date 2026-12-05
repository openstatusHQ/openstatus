import { emailDataSchema } from "@openstatus/db/src/schema";
import { EmailClient } from "@openstatus/emails/src/client";
import type { NotificationContext } from "@openstatus/notification-base";
import { getRegionInfo } from "@openstatus/regions";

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
