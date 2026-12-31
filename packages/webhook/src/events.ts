import { z } from "zod";

/** A table id as ConnectRPC writes it: a decimal string. */
export const decimalIdSchema = z
  .string()
  .regex(/^[1-9]\d*$/, "must be a positive integer as a decimal string");

const statusReportData = z.strictObject({ status_report: decimalIdSchema });
const statusReportUpdateData = z.strictObject({
  status_report_update: decimalIdSchema,
  status_report: decimalIdSchema,
});
const maintenanceData = z.strictObject({ maintenance: decimalIdSchema });
const maintenanceUpdateData = z.strictObject({
  maintenance_update: decimalIdSchema,
  maintenance: decimalIdSchema,
});
const incidentData = z.strictObject({ incident: decimalIdSchema });
const monitorData = z.strictObject({ monitor: decimalIdSchema });
const statusPageData = z.strictObject({ status_page: decimalIdSchema });
const pageComponentData = z.strictObject({ page_component: decimalIdSchema });
const notificationData = z.strictObject({ notification: decimalIdSchema });
const privateLocationData = z.strictObject({
  private_location: decimalIdSchema,
});

const draftData = z.strictObject({ draft: decimalIdSchema });

type EventDefinition = {
  description: string;
  /**
   * Resource name to id, never a snapshot. An update also names its parent,
   * the resource a receiver fetches to read it.
   */
  data: z.ZodObject;
};

/**
 * Every event type openstatus sends. A change to an update of a status report
 * or maintenance sends its own `*_update.*` and the parent's `*.updated`, as
 * the parent a receiver fetches holds its updates. Resolving is a change like
 * any other: an update is created and the report is updated. A page component has its own get, so its
 * changes send `page_component.*`, not the status page's `updated`.
 */
export const webhookEvents = {
  "status_report.created": {
    description: "A status report was created with its first update.",
    data: statusReportData,
  },
  "status_report.updated": {
    description:
      "A status report changed, or one of its updates was added, edited or deleted.",
    data: statusReportData,
  },
  "status_report.deleted": {
    description: "A status report was deleted.",
    data: statusReportData,
  },
  "status_report_update.created": {
    description:
      "An update was added to a status report, its first one included.",
    data: statusReportUpdateData,
  },
  "status_report_update.updated": {
    description:
      "An update of a status report was edited: its message, status, date or affected components.",
    data: statusReportUpdateData,
  },
  "status_report_update.deleted": {
    description:
      "An update of a status report was deleted, or went with its report.",
    data: statusReportUpdateData,
  },
  "maintenance.created": {
    description: "A maintenance was scheduled.",
    data: maintenanceData,
  },
  "maintenance.updated": {
    description:
      "A maintenance changed, or one of its updates was added, edited or deleted.",
    data: maintenanceData,
  },
  "maintenance.deleted": {
    description: "A maintenance was deleted.",
    data: maintenanceData,
  },
  "maintenance_update.created": {
    description:
      "An update was added to a maintenance, its first one included.",
    data: maintenanceUpdateData,
  },
  "maintenance_update.updated": {
    description: "An update of a maintenance was edited: its message or date.",
    data: maintenanceUpdateData,
  },
  "maintenance_update.deleted": {
    description:
      "An update of a maintenance was deleted, or went with its maintenance.",
    data: maintenanceUpdateData,
  },
  "incident.created": {
    description: "An incident was declared.",
    data: incidentData,
  },
  "incident.updated": {
    description:
      "An incident changed: its fields, status, acknowledgement, commander, linked status report or Slack channel.",
    data: incidentData,
  },
  "incident.deleted": {
    description: "An incident was deleted.",
    data: incidentData,
  },
  "monitor.created": {
    description: "A monitor was created or cloned.",
    data: monitorData,
  },
  "monitor.updated": {
    description:
      "A monitor's configuration changed: its settings, schedule, regions, tags or notification channels, or it was paused or resumed. Not sent when its status changes.",
    data: monitorData,
  },
  "monitor.deleted": {
    description: "A monitor was deleted.",
    data: monitorData,
  },
  "status_page.created": {
    description: "A status page was created.",
    data: statusPageData,
  },
  "status_page.updated": {
    description:
      "A status page's settings changed: its details, appearance, domain, access, locales or subscription channels.",
    data: statusPageData,
  },
  "status_page.deleted": {
    description: "A status page was deleted.",
    data: statusPageData,
  },
  "page_component.created": {
    description: "A component was added to a status page.",
    data: pageComponentData,
  },
  "page_component.updated": {
    description:
      "A status page component changed: its name, description, visibility, order or group.",
    data: pageComponentData,
  },
  "page_component.deleted": {
    description:
      "A component was removed from a status page, or went with its page or monitor.",
    data: pageComponentData,
  },
  "notification.created": {
    description: "A notification channel was created.",
    data: notificationData,
  },
  "notification.updated": {
    description:
      "A notification channel changed, or the monitors it alerts for.",
    data: notificationData,
  },
  "notification.deleted": {
    description: "A notification channel was deleted.",
    data: notificationData,
  },
  "private_location.created": {
    description: "A private location was created.",
    data: privateLocationData,
  },
  "private_location.updated": {
    description:
      "A private location's name, metadata or monitors changed. Not sent when its health status changes.",
    data: privateLocationData,
  },
  "private_location.deleted": {
    description: "A private location was deleted.",
    data: privateLocationData,
  },
  "draft.created": {
    description:
      "A draft was saved: a change to a status report or maintenance that is not public yet.",
    data: draftData,
  },
  "draft.updated": {
    description:
      "A draft was edited, published, discarded or expired. Read the draft for its status.",
    data: draftData,
  },
  "draft.deleted": {
    description:
      "A published or discarded draft was removed after its retention period.",
    data: draftData,
  },
  "webhook.test": {
    description: 'Sent by "Send test event" to one endpoint; not subscribable.',
    data: z.strictObject({}),
  },
} as const satisfies Record<string, EventDefinition>;

export type WebhookEventType = keyof typeof webhookEvents;

export const TEST_EVENT_TYPE = "webhook.test" satisfies WebhookEventType;

/** The types an endpoint can subscribe to: every type but `webhook.test`. */
export type SubscribableEventType = Exclude<
  WebhookEventType,
  typeof TEST_EVENT_TYPE
>;

export const webhookEventTypes = Object.keys(webhookEvents) as [
  WebhookEventType,
  ...WebhookEventType[],
];

export const subscribableEventTypes = webhookEventTypes.filter(
  (type): type is SubscribableEventType => type !== TEST_EVENT_TYPE,
) as [SubscribableEventType, ...SubscribableEventType[]];

export const webhookEventTypeSchema = z.enum(webhookEventTypes);
export const subscribableEventTypeSchema = z.enum(subscribableEventTypes);

export type WebhookEventData<T extends WebhookEventType> = z.infer<
  (typeof webhookEvents)[T]["data"]
>;

/** A type with its `data`, as an emitter records it. */
export type WebhookEvent = {
  [T in WebhookEventType]: { type: T; data: WebhookEventData<T> };
}[WebhookEventType];

export function isWebhookEventType(value: string): value is WebhookEventType {
  return Object.hasOwn(webhookEvents, value);
}

/**
 * The `data` of an event from the ids it is about:
 * `eventData("status_report.created", { status_report: 45 })` is
 * `{ status_report: "45" }`. Throws on a key or id the type does not take.
 */
export function eventData<T extends WebhookEventType>(
  type: T,
  ids: { [K in keyof WebhookEventData<T>]: number },
): WebhookEventData<T> {
  const data: Record<string, string> = {};
  for (const [key, id] of Object.entries(ids as Record<string, number>)) {
    if (!Number.isSafeInteger(id)) {
      throw new Error(`eventData(${type}): ${key} must be an integer id`);
    }
    data[key] = String(id);
  }
  return webhookEvents[type].data.parse(data) as WebhookEventData<T>;
}

/** The `data` of a stored event, checked against its type's schema. */
export function parseEventData(type: string, data: unknown): WebhookEvent {
  if (!isWebhookEventType(type)) {
    throw new Error(`Unknown webhook event type: ${JSON.stringify(type)}`);
  }
  return {
    type,
    data: webhookEvents[type].data.parse(data),
  } as WebhookEvent;
}
