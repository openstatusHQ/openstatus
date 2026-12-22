import { ntfyDataSchema } from "@openstatus/db/src/schema";
import {
  type EscalationNotificationContext,
  type NotificationContext,
  monitorTarget,
} from "@openstatus/notification-base";
import { safeFetch } from "@openstatus/utils";

export const sendAlert = async ({
  monitor,
  notification,
  statusCode,
  message,
}: NotificationContext) => {
  const notificationData = ntfyDataSchema.parse(JSON.parse(notification.data));
  const { name } = monitor;

  const body = `Your monitor ${name} / ${monitorTarget(monitor)} is down with ${
    statusCode ? `status code ${statusCode}` : `error: ${message}`
  }`;

  const authorization = notificationData.ntfy.token
    ? { Authorization: `Bearer ${notificationData.ntfy.token}` }
    : undefined;

  const url = notificationData.ntfy.serverUrl
    ? `${notificationData.ntfy.serverUrl}/${notificationData.ntfy.topic}`
    : `https://ntfy.sh/${notificationData.ntfy.topic}`;

  const res = await safeFetch(url, {
    method: "post",
    body,
    headers: {
      ...authorization,
    },
  });
  if (!res.ok) {
    throw new Error(
      `Failed to send alert notification: ${res.status} ${res.statusText}`,
    );
  }
};

export const sendRecovery = async ({
  monitor,
  notification,
}: NotificationContext) => {
  const notificationData = ntfyDataSchema.parse(JSON.parse(notification.data));
  const { name } = monitor;

  const body = `Your monitor ${name} / ${monitorTarget(monitor)} is up again`;
  const authorization = notificationData.ntfy.token
    ? { Authorization: `Bearer ${notificationData.ntfy.token}` }
    : undefined;

  const url = notificationData.ntfy.serverUrl
    ? `${notificationData.ntfy.serverUrl}/${notificationData.ntfy.topic}`
    : `https://ntfy.sh/${notificationData.ntfy.topic}`;

  const res = await safeFetch(url, {
    method: "post",
    body,
    headers: {
      ...authorization,
    },
  });
  if (!res.ok) {
    throw new Error(
      `Failed to send recovery notification: ${res.status} ${res.statusText}`,
    );
  }
};

export const sendDegraded = async ({
  monitor,
  notification,
}: NotificationContext) => {
  const notificationData = ntfyDataSchema.parse(JSON.parse(notification.data));
  const { name } = monitor;

  const body = `Your monitor ${name} / ${monitorTarget(monitor)} is degraded `;

  const authorization = notificationData.ntfy.token
    ? { Authorization: `Bearer ${notificationData.ntfy.token}` }
    : undefined;

  const url = notificationData.ntfy.serverUrl
    ? `${notificationData.ntfy.serverUrl}/${notificationData.ntfy.topic}`
    : `https://ntfy.sh/${notificationData.ntfy.topic}`;

  const res = await safeFetch(url, {
    method: "post",
    body,
    headers: {
      ...authorization,
    },
  });
  if (!res.ok) {
    throw new Error(
      `Failed to send degraded notification: ${res.status} ${res.statusText}`,
    );
  }
};

export const sendTest = async ({
  serverUrl,
  topic,
  token,
}: {
  topic: string;
  serverUrl?: string;
  token?: string;
}) => {
  const authorization = token
    ? { Authorization: `Bearer ${token}` }
    : undefined;
  const url = serverUrl ? `${serverUrl}/${topic}` : `https://ntfy.sh/${topic}`;
  try {
    const res = await safeFetch(url, {
      method: "post",
      body: "This is a test message from OpenStatus",
      headers: {
        ...authorization,
      },
    });
    if (!res.ok) {
      throw new Error(`Failed to send test: ${res.status} ${res.statusText}`);
    }
  } catch (err) {
    console.log(err);
    return false;
  }
  return true;
};

function sanitizeHeaderTitle(title: string): string {
  // HTTP header values only allow printable ASCII without CR/LF.
  const ascii = title
    .replace(/[\r\n]+/g, " ")
    .replace(/[^\x20-\x7E]/g, "")
    .trim();
  return ascii || "Escalation alert";
}

export const sendEscalation = async (
  ctx: EscalationNotificationContext,
): Promise<void> => {
  const notificationData = ntfyDataSchema.parse(
    JSON.parse(ctx.notification.data),
  );
  const url = notificationData.ntfy.serverUrl
    ? `${notificationData.ntfy.serverUrl}/${notificationData.ntfy.topic}`
    : `https://ntfy.sh/${notificationData.ntfy.topic}`;

  const res = await safeFetch(url, {
    method: "post",
    body: `${ctx.title}\n${ctx.message}\nPath: ${ctx.pathName} | Severity: ${ctx.severity} | Run #${ctx.runId}`,
    headers: {
      Title: sanitizeHeaderTitle(ctx.title),
      Priority: ctx.urgency === "high" ? "high" : "default",
      ...(notificationData.ntfy.token
        ? { Authorization: `Bearer ${notificationData.ntfy.token}` }
        : {}),
    },
  });
  if (!res.ok) {
    throw new Error(
      `Failed to send ntfy escalation: ${res.status} ${res.statusText}`,
    );
  }
};
