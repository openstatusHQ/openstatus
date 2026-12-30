import {
  type EscalationNotificationContext,
  formatStatusCode,
  type NotificationContext,
} from "@openstatus/notification-base";

import {
  OpsGenieCloseAlert,
  OpsGeniePayloadAlert,
  OpsGenieSchema,
} from "./schema";

/** A check that fails on its status code or an assertion carries no message. */
function describeFailure({
  monitor,
  message,
  statusCode,
}: Pick<NotificationContext, "monitor" | "message" | "statusCode">): string {
  if (message) return message;
  if (monitor.jobType === "heartbeat") return "No ping received";
  if (statusCode) return `Status code: ${formatStatusCode(statusCode)}`;
  return "No error message available";
}

export const sendAlert = async ({
  monitor,
  notification,
  statusCode,
  message,
}: NotificationContext) => {
  const { opsgenie } = OpsGenieSchema.parse(JSON.parse(notification.data));
  const { name } = monitor;
  const description = describeFailure({ monitor, message, statusCode });

  const event = OpsGeniePayloadAlert.parse({
    alias: `${monitor.id}`,
    message: `${name} is down`,
    description,
    details: {
      message: description,
      status: statusCode,
      severity: "down",
    },
  });

  const url =
    opsgenie.region === "eu"
      ? "https://api.eu.opsgenie.com/v2/alerts"
      : "https://api.opsgenie.com/v2/alerts";

  const res = await fetch(url, {
    method: "POST",
    body: JSON.stringify(event),
    headers: {
      "Content-Type": "application/json",
      Authorization: `GenieKey ${opsgenie.apiKey}`,
    },
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) {
    throw new Error(
      `Failed to send OpsGenie alert: ${res.status} ${res.statusText}`,
    );
  }
};

export const sendDegraded = async ({
  monitor,
  notification,
  statusCode,
  message,
}: NotificationContext) => {
  const { opsgenie } = OpsGenieSchema.parse(JSON.parse(notification.data));
  const { name } = monitor;
  const description = describeFailure({ monitor, message, statusCode });

  const event = OpsGeniePayloadAlert.parse({
    alias: `${monitor.id}`,
    message: `${name} is degraded`,
    description,
    details: {
      message: description,
      status: statusCode,
      severity: "degraded",
    },
  });

  const url =
    opsgenie.region === "eu"
      ? "https://api.eu.opsgenie.com/v2/alerts"
      : "https://api.opsgenie.com/v2/alerts";
  const res = await fetch(url, {
    method: "POST",
    body: JSON.stringify(event),
    headers: {
      "Content-Type": "application/json",
      Authorization: `GenieKey ${opsgenie.apiKey}`,
    },
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) {
    throw new Error(
      `Failed to send OpsGenie degraded alert: ${res.status} ${res.statusText}`,
    );
  }
};

export const sendRecovery = async ({
  monitor,
  notification,
}: NotificationContext) => {
  const { opsgenie } = OpsGenieSchema.parse(JSON.parse(notification.data));

  const url =
    opsgenie.region === "eu"
      ? `https://api.eu.opsgenie.com/v2/alerts/${monitor.id}/close?identifierType=alias`
      : `https://api.opsgenie.com/v2/alerts/${monitor.id}/close?identifierType=alias`;

  const event = OpsGenieCloseAlert.parse({});
  const res = await fetch(url, {
    method: "POST",
    body: JSON.stringify(event),
    headers: {
      "Content-Type": "application/json",
      Authorization: `GenieKey ${opsgenie.apiKey}`,
    },
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) {
    throw new Error(
      `Failed to close OpsGenie alert: ${res.status} ${res.statusText}`,
    );
  }
};
export const sendTest = async (props: {
  apiKey: string;
  region: "eu" | "us";
}) => {
  const { apiKey, region } = props;

  const url =
    region === "eu"
      ? "https://api.eu.opsgenie.com/v2/alerts"
      : "https://api.opsgenie.com/v2/alerts";

  const alert = OpsGeniePayloadAlert.parse({
    alias: "test-openstatus",
    message: "Test Alert <OpenStatus>",
    description:
      "If you can read this, your OpsGenie integration is functioning correctly! Please ignore this alert and delete it.",
  });

  try {
    const res = await fetch(url, {
      method: "POST",
      body: JSON.stringify(alert),
      headers: {
        "Content-Type": "application/json",
        Authorization: `GenieKey ${apiKey}`,
        "Access-Control-Allow-Origin": "*",
      },
      signal: AbortSignal.timeout(10_000),
    });
    console.log(await res.json());
    return true;
  } catch (err) {
    console.log(err);
    return false;
  }
};

export const sendEscalation = async (
  ctx: EscalationNotificationContext,
): Promise<void> => {
  const { opsgenie } = OpsGenieSchema.parse(JSON.parse(ctx.notification.data));

  const event = {
    alias: `escalation_run:${ctx.runId}:${ctx.nodeId}`,
    message: ctx.title,
    description: ctx.message,
    source: "OpenStatus",
    details: {
      runId: String(ctx.runId),
      nodeId: ctx.nodeId,
      pathName: ctx.pathName,
      ...(ctx.stepLabel ? { stepLabel: ctx.stepLabel } : {}),
      message: ctx.message,
      severity: ctx.severity,
      urgency: ctx.urgency,
      triggeredAt: ctx.triggeredAt,
    },
  };

  const url =
    opsgenie.region === "eu"
      ? "https://api.eu.opsgenie.com/v2/alerts"
      : "https://api.opsgenie.com/v2/alerts";

  const res = await fetch(url, {
    method: "POST",
    body: JSON.stringify(event),
    headers: {
      "Content-Type": "application/json",
      Authorization: `GenieKey ${opsgenie.apiKey}`,
    },
  });
  if (!res.ok) {
    throw new Error(
      `Failed to send OpsGenie escalation: ${res.status} ${res.statusText}`,
    );
  }
};

export { OpsGenieSchema };
