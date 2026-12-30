import { telegramDataSchema } from "@openstatus/db/src/schema";
import {
  type EscalationNotificationContext,
  type NotificationContext,
  monitorTarget,
} from "@openstatus/notification-base";

export const sendAlert = async ({
  monitor,
  notification,
  statusCode,
  message,
}: NotificationContext) => {
  const notificationData = telegramDataSchema.parse(
    JSON.parse(notification.data),
  );
  const { name } = monitor;

  const body = `Your monitor ${name} / ${monitorTarget(monitor)} is down with ${
    statusCode ? `status code ${statusCode}` : `error: ${message}`
  }`;

  await sendMessage({
    chatId: notificationData.telegram.chatId,
    message: body,
  });
};

export const sendRecovery = async ({
  monitor,
  notification,
}: NotificationContext) => {
  const notificationData = telegramDataSchema.parse(
    JSON.parse(notification.data),
  );
  const { name } = monitor;

  const body = `Your monitor ${name} / ${monitorTarget(monitor)} is up again`;
  await sendMessage({
    chatId: notificationData.telegram.chatId,
    message: body,
  });
};

export const sendDegraded = async ({
  monitor,
  notification,
}: NotificationContext) => {
  const notificationData = telegramDataSchema.parse(
    JSON.parse(notification.data),
  );
  const { name } = monitor;

  const body = `Your monitor ${name} / ${monitorTarget(monitor)} is degraded `;

  await sendMessage({
    chatId: notificationData.telegram.chatId,
    message: body,
  });
};

export const sendTest = async ({ chatId }: { chatId: string }) => {
  try {
    await sendMessage({
      chatId,
      message: "This is a test message from OpenStatus. You are good to go!",
    });
  } catch (err) {
    console.log(err);
    return false;
  }
  return true;
};

export const sendEscalation = async (
  ctx: EscalationNotificationContext,
): Promise<void> => {
  const notificationData = telegramDataSchema.parse(
    JSON.parse(ctx.notification.data),
  );
  const stepLine = ctx.stepLabel ? `\nStep: ${ctx.stepLabel}` : "";
  await sendMessage({
    chatId: notificationData.telegram.chatId,
    message: `[${ctx.severity.toUpperCase()}] ${ctx.title}\n${ctx.message}\nPath: ${ctx.pathName}${stepLine}\nUrgency: ${ctx.urgency} | Run #${ctx.runId}`,
  });
};

export async function sendMessage({
  chatId,
  message,
}: {
  chatId: string;
  message: string;
}) {
  if (!process.env.TELEGRAM_BOT_TOKEN) {
    throw new Error("TELEGRAM_BOT_TOKEN is not set");
  }
  const params = new URLSearchParams({ chat_id: chatId, text: message });
  const res = await fetch(
    `https://api.telegram.org/bot${process.env.TELEGRAM_BOT_TOKEN}/sendMessage?${params}`,
    { signal: AbortSignal.timeout(10_000) },
  );
  if (!res.ok) {
    throw new Error(
      `Failed to send telegram message: ${res.status} ${res.statusText}`,
    );
  }
  return res;
}
