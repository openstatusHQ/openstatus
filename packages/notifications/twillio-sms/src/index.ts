import { phoneDataSchema } from "@openstatus/db/src/schema";
import {
  type EscalationNotificationContext,
  type NotificationContext,
  monitorTarget,
} from "@openstatus/notification-base";

import { env } from "./env";

async function sendSms(to: string, message: string, label: string) {
  const body = new FormData();
  body.set("To", to);
  body.set("From", "+14807252613");
  body.set("Body", message);

  const res = await fetch(
    `https://api.twilio.com/2010-04-01/Accounts/${env.TWILLIO_ACCOUNT_ID}/Messages.json`,
    {
      method: "post",
      body,
      headers: {
        Authorization: `Basic ${btoa(
          `${env.TWILLIO_ACCOUNT_ID}:${env.TWILLIO_AUTH_TOKEN}`,
        )}`,
      },
      signal: AbortSignal.timeout(10_000),
    },
  );
  if (!res.ok) {
    throw new Error(`Failed to send ${label}: ${res.status} ${res.statusText}`);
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
    `Your monitor ${monitor.name} / ${monitorTarget(monitor)} is degraded `,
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
