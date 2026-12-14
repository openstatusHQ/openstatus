import { z } from "zod";

/** A table id as ConnectRPC writes it: a decimal string. */
export const decimalIdSchema = z
  .string()
  .regex(/^[1-9]\d*$/, "must be a positive integer as a decimal string");

const statusReportData = z.strictObject({ status_report: decimalIdSchema });
const maintenanceData = z.strictObject({ maintenance: decimalIdSchema });
const incidentData = z.strictObject({ incident: decimalIdSchema });

type EventDefinition = {
  description: string;
  /** Resource name to id, never a snapshot: each key has a ConnectRPC get. */
  data: z.ZodObject;
};

/**
 * Every event type openstatus sends. `*.updated` also covers the updates of a
 * status report or maintenance (added, edited, deleted): `data` names the
 * parent, the resource a receiver can fetch. `*.resolved` is sent in addition
 * to the `*.updated` of the same change.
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
  "status_report.resolved": {
    description:
      "A status report was resolved: an update with status resolved was added.",
    data: statusReportData,
  },
  "status_report.deleted": {
    description: "A status report was deleted.",
    data: statusReportData,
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
  "incident.created": {
    description: "An incident was declared.",
    data: incidentData,
  },
  "incident.updated": {
    description: "An incident or its timeline changed.",
    data: incidentData,
  },
  "incident.resolved": {
    description: "An incident was resolved.",
    data: incidentData,
  },
  "incident.deleted": {
    description: "An incident was deleted.",
    data: incidentData,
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
