import { slackDataSchema } from "@openstatus/db/src/schema";
import {
  COLORS,
  type EscalationNotificationContext,
  type NotificationContext,
  buildCommonMessageData,
} from "@openstatus/notification-base";
import { safeFetch } from "@openstatus/utils";

import {
  buildAlertBlocks,
  buildDegradedBlocks,
  buildRecoveryBlocks,
} from "./blocks";

const postToWebhook = async (
  body: Record<string, unknown>,
  webhookUrl: string,
) => {
  if (!webhookUrl || webhookUrl.trim() === "") {
    throw new Error("Slack webhook URL is required");
  }

  const res = await safeFetch(webhookUrl, {
    method: "POST",
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    throw new Error(
      `Failed to send Slack notification: ${res.status} ${res.statusText}`,
    );
  }
};

export const sendAlert = async ({
  monitor,
  notification,
  statusCode,
  message,
  cronTimestamp,
  latency,
  regions,
}: NotificationContext) => {
  const notificationData = slackDataSchema.parse(JSON.parse(notification.data));
  const { slack: webhookUrl } = notificationData;

  const context = {
    monitor,
    notification,
    statusCode,
    message,
    cronTimestamp,
    latency,
    regions,
  };

  const data = buildCommonMessageData(context);
  const blocks = buildAlertBlocks(data);

  await postToWebhook(
    {
      attachments: [
        {
          color: COLORS.red,
          blocks,
        },
      ],
    },
    webhookUrl,
  );
};

export const sendRecovery = async ({
  monitor,
  notification,
  statusCode,
  message,
  incident,
  cronTimestamp,
  regions,
  latency,
}: NotificationContext) => {
  const notificationData = slackDataSchema.parse(JSON.parse(notification.data));
  const { slack: webhookUrl } = notificationData;

  const context = {
    monitor,
    notification,
    statusCode,
    message,
    cronTimestamp,
    latency,
    regions,
  };

  const data = buildCommonMessageData(context, { incident });
  const blocks = buildRecoveryBlocks(data);

  await postToWebhook(
    {
      attachments: [
        {
          color: COLORS.green,
          blocks,
        },
      ],
    },
    webhookUrl,
  );
};

export const sendDegraded = async ({
  monitor,
  notification,
  statusCode,
  message,
  incident,
  cronTimestamp,
  regions,
  latency,
}: NotificationContext) => {
  const notificationData = slackDataSchema.parse(JSON.parse(notification.data));
  const { slack: webhookUrl } = notificationData;

  const context = {
    monitor,
    notification,
    statusCode,
    message,
    cronTimestamp,
    latency,
    regions,
  };

  const data = buildCommonMessageData(context, { incident });
  const blocks = buildDegradedBlocks(data);

  await postToWebhook(
    {
      attachments: [
        {
          color: COLORS.yellow,
          blocks,
        },
      ],
    },
    webhookUrl,
  );
};

export const sendTestSlackMessage = async (webhookUrl: string) => {
  await postToWebhook(
    {
      attachments: [
        {
          color: COLORS.green,
          blocks: [
            {
              type: "header",
              text: {
                type: "plain_text",
                text: "Test Notification",
                emoji: false,
              },
            },
            {
              type: "section",
              text: {
                type: "mrkdwn",
                text: "`🧪 Your Slack webhook is configured correctly!`",
              },
            },
            {
              type: "divider",
            },
            {
              type: "section",
              fields: [
                {
                  type: "mrkdwn",
                  text: "*Status*\nWebhook Connected",
                },
                {
                  type: "mrkdwn",
                  text: "*Type*\nTest Notification",
                },
              ],
            },
            {
              type: "section",
              text: {
                type: "mrkdwn",
                text: "*Next Steps*\nYou will receive notifications here when your monitors trigger fail, recover, or degrades.",
              },
            },
            {
              type: "actions",
              elements: [
                {
                  type: "button",
                  text: {
                    type: "plain_text",
                    text: "View Dashboard",
                    emoji: true,
                  },
                  url: "https://app.openstatus.dev",
                  action_id: "view_dashboard",
                },
              ],
            },
          ],
        },
      ],
    },
    webhookUrl,
  );
};

export const sendEscalation = async (
  ctx: EscalationNotificationContext,
): Promise<void> => {
  const { slack: webhookUrl } = slackDataSchema.parse(
    JSON.parse(ctx.notification.data),
  );
  const fields = [
    { type: "mrkdwn", text: `*Path*\n${ctx.pathName}` },
    { type: "mrkdwn", text: `*Severity*\n${ctx.severity}` },
    { type: "mrkdwn", text: `*Urgency*\n${ctx.urgency}` },
    { type: "mrkdwn", text: `*Run ID*\n#${ctx.runId}` },
    ...(ctx.stepLabel
      ? [{ type: "mrkdwn", text: `*Step*\n${ctx.stepLabel}` }]
      : []),
  ];

  await postToWebhook(
    {
      attachments: [
        {
          color: ctx.urgency === "high" ? COLORS.red : COLORS.yellow,
          blocks: [
            {
              type: "header",
              text: {
                type: "plain_text",
                text: ctx.title.slice(0, 150),
                emoji: true,
              },
            },
            {
              type: "section",
              text: { type: "mrkdwn", text: ctx.message },
            },
            {
              type: "section",
              fields,
            },
          ],
        },
      ],
    },
    webhookUrl,
  );
};
