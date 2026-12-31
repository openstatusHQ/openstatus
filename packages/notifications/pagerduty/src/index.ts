import { pagerdutyDataSchema } from "@openstatus/db/src/schema";
import type {
  EscalationNotificationContext,
  NotificationContext,
} from "@openstatus/notification-base";

import {
  PagerDutySchema,
  resolveEventPayloadSchema,
  triggerEventPayloadSchema,
} from "./schema/config";

async function enqueueAll(
  events: unknown[],
  failure: (res: Response) => string,
): Promise<void> {
  let firstError: unknown;
  for (const event of events) {
    try {
      const res = await fetch("https://events.pagerduty.com/v2/enqueue", {
        method: "POST",
        body: JSON.stringify(event),
      });
      if (!res.ok) {
        throw new Error(failure(res));
      }
    } catch (err) {
      console.log(err);
      firstError ??= err;
    }
  }
  if (firstError) {
    throw firstError;
  }
}

export const sendAlert = async ({
  monitor,
  notification,
  statusCode,
  message,
  cronTimestamp,
}: NotificationContext) => {
  const data = pagerdutyDataSchema.parse(JSON.parse(notification.data));

  const notificationData = PagerDutySchema.parse(JSON.parse(data.pagerduty));

  const { name } = monitor;

  const events = notificationData.integration_keys.map((integrationKey) => {
    const { integration_key } = integrationKey;
    return triggerEventPayloadSchema.parse({
      routing_key: integration_key,
      dedup_key: `${monitor.id}`,
      event_action: "trigger",
      payload: {
        summary: `${name} is down`,
        source: "Open Status",
        severity: "error",
        timestamp: new Date(cronTimestamp).toISOString(),
        custom_details: {
          statusCode,
          message,
        },
      },
    });
  });

  await enqueueAll(events, () => "Failed to send alert notification");
};

export const sendDegraded = async ({
  monitor,
  notification,
  statusCode,
  message,
}: NotificationContext) => {
  const data = pagerdutyDataSchema.parse(JSON.parse(notification.data));

  const notificationData = PagerDutySchema.parse(JSON.parse(data.pagerduty));
  const { name } = monitor;

  const events = notificationData.integration_keys.map((integrationKey) => {
    const { integration_key } = integrationKey;

    return triggerEventPayloadSchema.parse({
      routing_key: integration_key,
      dedup_key: `${monitor.id}`,
      event_action: "trigger",
      payload: {
        summary: `${name} is degraded`,
        source: "Open Status",
        severity: "warning",
        timestamp: new Date().toISOString(),
        custom_details: {
          statusCode,
          message,
        },
      },
    });
  });

  await enqueueAll(events, () => "Failed to send alert notification");
};

export const sendRecovery = async ({
  monitor,
  notification,
}: NotificationContext) => {
  const data = pagerdutyDataSchema.parse(JSON.parse(notification.data));

  const notificationData = PagerDutySchema.parse(JSON.parse(data.pagerduty));

  const events = notificationData.integration_keys.map((integrationKey) => {
    return resolveEventPayloadSchema.parse({
      routing_key: integrationKey.integration_key,
      dedup_key: `${monitor.id}`,
      event_action: "resolve",
    });
  });

  await enqueueAll(events, () => "Failed to send alert notification");
};

export const sendTest = async ({
  integrationKey,
}: {
  integrationKey: string;
}) => {
  console.log("Sending test alert to PagerDuty");
  try {
    const event = triggerEventPayloadSchema.parse({
      routing_key: integrationKey,
      dedup_key: "openstatus-test",
      event_action: "trigger",
      payload: {
        summary: "This is a test from OpenStatus",
        source: "Open Status",
        severity: "error",
        timestamp: new Date().toISOString(),
        custom_details: {
          statusCode: 418,
          message: 'I"m a teapot',
        },
      },
    });

    const res = await fetch("https://events.pagerduty.com/v2/enqueue", {
      method: "POST",
      body: JSON.stringify(event),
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
function mapEscalationSeverity(
  severity: string,
): "critical" | "error" | "warning" | "info" {
  switch (severity.toLowerCase()) {
    case "critical":
      return "critical";
    case "major":
      return "error";
    case "minor":
      return "warning";
    case "info":
      return "info";
    default:
      return "error";
  }
}

export const sendEscalation = async (
  ctx: EscalationNotificationContext,
): Promise<void> => {
  const data = pagerdutyDataSchema.parse(JSON.parse(ctx.notification.data));
  const notificationData = PagerDutySchema.parse(JSON.parse(data.pagerduty));

  const events = notificationData.integration_keys.map((integrationKey) => {
    return triggerEventPayloadSchema.parse({
      routing_key: integrationKey.integration_key,
      dedup_key: `escalation_run:${ctx.runId}:${ctx.nodeId}`,
      event_action: "trigger",
      payload: {
        summary: ctx.title,
        source: "Open Status",
        severity: mapEscalationSeverity(ctx.severity),
        timestamp: ctx.triggeredAt,
        custom_details: {
          runId: ctx.runId,
          nodeId: ctx.nodeId,
          pathName: ctx.pathName,
          ...(ctx.stepLabel ? { stepLabel: ctx.stepLabel } : {}),
          message: ctx.message,
          ...(ctx.summary ? { summary: ctx.summary } : {}),
          severity: ctx.severity,
          urgency: ctx.urgency,
        },
      },
    });
  });

  await enqueueAll(
    events,
    (res) =>
      `Failed to send PagerDuty escalation: ${res.status} ${res.statusText}`,
  );
};

export { PagerDutySchema };
