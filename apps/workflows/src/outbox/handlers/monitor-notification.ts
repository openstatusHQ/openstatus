import { getLogger } from "@logtape/logtape";
import type {
  Monitor,
  MonitorIncident,
  Notification,
} from "@openstatus/db/src/schema";
import {
  selectMonitorSchema,
  selectNotificationSchema,
} from "@openstatus/db/src/schema";
import type {
  ClaimedRow,
  DeadEntry,
  DeliveryOutcome,
  Handler,
  Outbox,
} from "@openstatus/outbox";
import {
  type MonitorNotificationPayload,
  alertChannelKey,
  listAttachedAlertChannels,
  loadOutboxDeliveryRows,
  loadSmsQuotaBlocked,
  monitorNotification,
  notificationTriggerStatements,
  oldestPendingInLegacyOutbox,
} from "@openstatus/services/notification";
import * as Sentry from "@sentry/node";

import { providerToFunction } from "../../checker/utils";
import { env } from "../../env";
import { checkerAudit } from "../../utils/audit-log";

const logger = getLogger(["workflow", "outbox", "monitor-notification"]);

type Row = ClaimedRow<MonitorNotificationPayload>;

const SEND_METHOD = {
  alert: "sendAlert",
  recovery: "sendRecovery",
  degraded: "sendDegraded",
} as const;

export type MonitorNotificationDeps = {
  monitors: Map<number, Monitor>;
  notifications: Map<number, Notification>;
  incidents: Map<number, MonitorIncident>;
  smsBlocked: Map<number, boolean>;
  /** Per channel, the oldest `cron_timestamp` pending in `notification_outbox`. */
  pendingInLegacy: Map<string, number>;
  /** Channels still attached to their monitor. */
  attached: Set<string>;
};

/** What the handler calls out to; tests pass fakes. */
export type MonitorNotificationHandlerDeps = {
  load: (rows: Row[]) => Promise<MonitorNotificationDeps>;
  send: (args: {
    row: Row;
    monitor: Monitor;
    notification: Notification;
    incident: MonitorIncident | undefined;
  }) => Promise<void>;
  publishSent: (rows: Row[]) => Promise<void>;
  reportDead: (entries: DeadEntry<MonitorNotificationPayload>[]) => void;
};

async function load(rows: Row[]): Promise<MonitorNotificationDeps> {
  const payloads = rows.map((row) => row.payload);
  const {
    monitors: monitorRows,
    notifications: notificationRows,
    incidents: incidentRows,
  } = await loadOutboxDeliveryRows({
    monitorIds: [...new Set(payloads.map((payload) => payload.monitorId))],
    notificationIds: [
      ...new Set(payloads.map((payload) => payload.notificationId)),
    ],
    incidentIds: [
      ...new Set(
        payloads
          .map((payload) => payload.incidentId)
          .filter((id): id is number => id !== null),
      ),
    ],
  });

  const monitors = new Map<number, Monitor>();
  for (const row of monitorRows) {
    const parsed = selectMonitorSchema.safeParse(row);
    if (parsed.success) monitors.set(row.id, parsed.data);
  }

  const notifications = new Map<number, Notification>();
  for (const row of notificationRows) {
    const parsed = selectNotificationSchema.safeParse(row);
    if (parsed.success) notifications.set(row.id, parsed.data);
  }

  const incidents = new Map<number, MonitorIncident>();
  for (const row of incidentRows) incidents.set(row.id, row);

  const smsWorkspaces = [
    ...new Set(
      rows
        .filter(
          (row) =>
            notifications.get(row.payload.notificationId)?.provider === "sms",
        )
        .map((row) => row.workspaceId)
        .filter((id): id is number => id !== null),
    ),
  ];
  const smsBlocked = await loadSmsQuotaBlocked({ workspaceIds: smsWorkspaces });
  const pendingInLegacy = await oldestPendingInLegacyOutbox(payloads);
  const attached = await listAttachedAlertChannels(payloads);

  return {
    monitors,
    notifications,
    incidents,
    smsBlocked,
    pendingInLegacy,
    attached,
  };
}

async function send(args: {
  row: Row;
  monitor: Monitor;
  notification: Notification;
  incident: MonitorIncident | undefined;
}): Promise<void> {
  const { row, monitor, notification, incident } = args;
  const { payload } = row;
  await providerToFunction[notification.provider][
    SEND_METHOD[payload.eventType]
  ]({
    monitor,
    notification,
    statusCode: payload.statusCode ?? undefined,
    message: payload.message ?? undefined,
    cronTimestamp: payload.cronTimestamp,
    regions: payload.regions,
    latency: payload.latency ?? undefined,
    incident,
  });
}

async function publishSent(rows: Row[]): Promise<void> {
  await Promise.all(
    rows.map(({ payload }) =>
      checkerAudit.publishAuditLog({
        id: `monitor:${payload.monitorId}`,
        action: "notification.sent",
        targets: [{ id: String(payload.monitorId), type: "monitor" }],
        metadata: {
          provider: payload.provider,
          cronTimestamp: payload.cronTimestamp,
          type: payload.eventType,
          notificationId: payload.notificationId,
        },
      }),
    ),
  );
}

/** `payload` is null when the row did not parse; the row's keys still say which monitor. */
function reportDead(entries: DeadEntry<MonitorNotificationPayload>[]): void {
  for (const { row, payload, error } of entries) {
    logger.error("Notification dead-lettered", {
      outbox_id: row.id,
      subject_key: row.subjectKey,
      workspace_id: row.workspaceId,
      monitor_id: payload?.monitorId,
      notification_id: payload?.notificationId,
      provider: payload?.provider,
      event_type: payload?.eventType,
      attempts: row.attempts,
      error_message: error,
    });
    Sentry.captureException(
      new Error(
        `Notification dead-lettered: ${payload?.provider ?? "unknown"} for ${row.subjectKey}`,
      ),
      {
        tags: {
          provider: payload?.provider ?? "unknown",
          event_type: payload?.eventType ?? "unknown",
          from_status: payload?.fromStatus ?? "unknown",
          to_status: payload?.toStatus ?? "unknown",
        },
        extra: {
          outbox_id: row.id,
          monitor_id: payload?.monitorId,
          notification_id: payload?.notificationId,
          workspace_id: row.workspaceId,
          attempts: row.attempts,
          final_error: error,
        },
      },
    );
  }
}

export const defaultMonitorNotificationHandlerDeps: MonitorNotificationHandlerDeps =
  { load, send, publishSent, reportDead };

/**
 * Today's monitor drainer on the generic engine: the same reads, sends, SMS
 * quota check, trigger row and audit event. A thrown send is a retry; the
 * engine owns backoff, leases, the deadline and shutdown.
 */
export function createMonitorNotificationHandler(
  deps: MonitorNotificationHandlerDeps = defaultMonitorNotificationHandlerDeps,
  timeoutMs?: number,
): Handler<MonitorNotificationPayload, MonitorNotificationDeps> {
  return {
    timeoutMs,
    load: (rows) => deps.load(rows),
    async deliver(row, loaded): Promise<DeliveryOutcome> {
      const { payload } = row;
      // A workspace that just moved here can still have an alert in the old
      // store; its recovery waits behind it. Removed with the legacy store.
      const olderInLegacy = loaded.pendingInLegacy.get(
        alertChannelKey(payload),
      );
      if (
        olderInLegacy !== undefined &&
        olderInLegacy < payload.cronTimestamp
      ) {
        throw new Error("an older alert is pending in notification_outbox");
      }

      const monitor = loaded.monitors.get(payload.monitorId);
      const found = loaded.notifications.get(payload.notificationId);
      // Ids are reused (no AUTOINCREMENT): a channel created after this one was
      // deleted can hold its id, in any workspace, and must not get its alert.
      const notification =
        found?.workspaceId === row.workspaceId &&
        found?.provider === payload.provider
          ? found
          : undefined;
      // No foreign key removes the row here, so a deleted channel is a skip.
      if (
        !monitor ||
        monitor.deletedAt ||
        monitor.workspaceId !== row.workspaceId ||
        !notification
      ) {
        return {
          status: "skipped",
          reason: "monitor or notification no longer exists",
        };
      }

      // Detached since the transition: the monitor no longer alerts this channel.
      if (!loaded.attached.has(alertChannelKey(payload))) {
        return {
          status: "skipped",
          reason: "notification no longer attached to the monitor",
        };
      }

      if (
        notification.provider === "sms" &&
        row.workspaceId !== null &&
        loaded.smsBlocked.get(row.workspaceId) === true
      ) {
        return { status: "skipped", reason: "sms-quota-exceeded" };
      }

      await deps.send({
        row,
        monitor,
        notification,
        incident:
          payload.incidentId === null
            ? undefined
            : loaded.incidents.get(payload.incidentId),
      });
      return { status: "delivered" };
    },
    settleStatements: (rows) =>
      notificationTriggerStatements(rows.map((row) => row.payload)),
    onDelivered: (rows) => deps.publishSent(rows),
    onDead: (entries) => deps.reportDead(entries),
  };
}

export function attachMonitorNotificationHandler(
  outbox: Pick<Outbox<"alerts">, "handle">,
  deps: MonitorNotificationHandlerDeps = defaultMonitorNotificationHandlerDeps,
): void {
  outbox.handle(
    monitorNotification,
    createMonitorNotificationHandler(deps, env().NOTIFICATION_TIMEOUT_MS),
  );
}
