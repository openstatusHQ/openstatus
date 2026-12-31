import { phoneDataSchema } from "@openstatus/db/src/schema";
import {
  type EscalationNotificationContext,
  type NotificationContext,
  monitorTarget,
} from "@openstatus/notification-base";

import { env } from "./env";

const DEFAULT_API_URL = "https://api.farazsms.com";
const SIMPLE_SMS_ENDPOINT = "/ws/v1/sms/simple";

async function sendSms(to: string, message: string, label: string) {
  const apiKey = process.env.FARAZSMS_API_KEY ?? env.FARAZSMS_API_KEY;
  const lineNumber =
    process.env.FARAZSMS_LINE_NUMBER ?? env.FARAZSMS_LINE_NUMBER;
  const baseUrl = (
    process.env.FARAZSMS_API_URL ??
    env.FARAZSMS_API_URL ??
    DEFAULT_API_URL
  ).replace(/\/+$/, "");

  if (!apiKey) {
    throw new Error("FARAZSMS_API_KEY is required");
  }
  if (!lineNumber) {
    throw new Error("FARAZSMS_LINE_NUMBER is required");
  }

  const res = await fetch(`${baseUrl}${SIMPLE_SMS_ENDPOINT}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
      "Api-Key": apiKey,
    },
    body: JSON.stringify({
      line_number: lineNumber,
      text: message,
      recipients: [to],
      number_format: "english",
    }),
  });

  if (!res.ok) {
    throw new Error(
      `Failed to send ${label} via Faraz SMS: ${res.status} ${res.statusText}`,
    );
  }
}

export const sendAlert = async ({
  monitor,
  notification,
  statusCode,
  message,
}: NotificationContext) => {
  const notificationData = phoneDataSchema.parse(JSON.parse(notification.data));
  await sendSms(
    notificationData.sms,
    `Your monitor ${monitor.name} / ${monitorTarget(monitor)} is down with ${
      statusCode ? `status code ${statusCode}` : `error: ${message}`
    }`,
    "SMS",
  );
};

export const sendRecovery = async ({
  monitor,
  notification,
}: NotificationContext) => {
  const notificationData = phoneDataSchema.parse(JSON.parse(notification.data));
  await sendSms(
    notificationData.sms,
    `Your monitor ${monitor.name} / ${monitorTarget(monitor)} is up again`,
    "SMS",
  );
};

export const sendDegraded = async ({
  monitor,
  notification,
}: NotificationContext) => {
  const notificationData = phoneDataSchema.parse(JSON.parse(notification.data));
  await sendSms(
    notificationData.sms,
    `Your monitor ${monitor.name} / ${monitorTarget(monitor)} is degraded`,
    "SMS",
  );
};

export const sendEscalation = async (
  ctx: EscalationNotificationContext,
): Promise<void> => {
  const notificationData = phoneDataSchema.parse(
    JSON.parse(ctx.notification.data),
  );
  await sendSms(
    notificationData.sms,
    `[${ctx.severity}] ${ctx.title}: ${ctx.message}`,
    "escalation SMS",
  );
};
