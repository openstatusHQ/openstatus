import type {
  MonitorIncident,
  Monitor,
  Notification,
} from "@openstatus/db/src/schema";

/**
 * Common context passed to all notification providers
 */
export interface NotificationContext {
  monitor: Monitor;
  notification: Notification;
  statusCode?: number;
  message?: string;
  cronTimestamp: number;
  regions?: string[];
  latency?: number;
  incident?: MonitorIncident;
}

/**
 * Formatted common message data ready for rendering
 */
export interface FormattedMessageData {
  monitorName: string;
  monitorUrl: string;
  monitorMethod?: string;
  monitorJobType: string;
  statusCodeFormatted: string;
  errorMessage: string;
  timestampFormatted: string;
  regionsDisplay: string;
  latencyDisplay: string;
  dashboardUrl: string;
  incidentDuration?: string;
}

/**
 * Notification type discriminator
 */
export type NotificationType = "alert" | "recovery" | "degraded";

/**
 * Monitor-independent context passed to all notification providers for
 * escalation steps.
 */
export interface EscalationNotificationContext {
  notification: Notification;
  runId: number;
  nodeId: string;
  pathName: string;
  stepLabel?: string | null;
  title: string;
  summary?: string | null;
  message: string;
  severity: string;
  urgency: "high" | "low";
  triggeredAt: string; // ISO-8601
}
