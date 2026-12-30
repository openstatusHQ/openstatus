import {
  type WebhookDelivery,
  WebhookDeliveryStatus,
  WebhookDeliveryTrigger,
  type WebhookEndpoint,
  WebhookEndpointDisabledReason,
  WebhookEndpointStatus,
} from "@openstatus/proto/webhook/v1";
import type {
  WebhookDelivery as DBWebhookDelivery,
  WebhookEndpoint as DBWebhookEndpoint,
} from "@openstatus/services";
import type { PublicWebhookEndpoint } from "@openstatus/services/webhook";

import { invalidEnumError } from "./errors";

type DbEndpointStatus = DBWebhookEndpoint["status"];
type DbDisabledReason = NonNullable<DBWebhookEndpoint["disabledReason"]>;

export function protoEndpointStatusToDb(
  status: WebhookEndpointStatus,
): DbEndpointStatus {
  switch (status) {
    case WebhookEndpointStatus.ACTIVE:
      return "active";
    case WebhookEndpointStatus.DISABLED:
      return "disabled";
    default:
      throw invalidEnumError("status");
  }
}

function dbEndpointStatusToProto(
  status: DbEndpointStatus,
): WebhookEndpointStatus {
  switch (status) {
    case "active":
      return WebhookEndpointStatus.ACTIVE;
    case "disabled":
      return WebhookEndpointStatus.DISABLED;
  }
}

function dbDisabledReasonToProto(
  reason: DbDisabledReason,
): WebhookEndpointDisabledReason {
  switch (reason) {
    case "manual":
      return WebhookEndpointDisabledReason.MANUAL;
    case "failing":
      return WebhookEndpointDisabledReason.FAILING;
    case "gone":
      return WebhookEndpointDisabledReason.GONE;
  }
}

function dbTriggerToProto(
  trigger: DBWebhookDelivery["trigger"],
): WebhookDeliveryTrigger {
  switch (trigger) {
    case "event":
      return WebhookDeliveryTrigger.EVENT;
    case "replay":
      return WebhookDeliveryTrigger.REPLAY;
    case "test":
      return WebhookDeliveryTrigger.TEST;
  }
}

function dbDeliveryStatusToProto(
  status: DBWebhookDelivery["status"],
): WebhookDeliveryStatus {
  switch (status) {
    case "pending":
      return WebhookDeliveryStatus.PENDING;
    case "success":
      return WebhookDeliveryStatus.SUCCESS;
    case "failed":
      return WebhookDeliveryStatus.FAILED;
  }
}

/** Without its secrets: lists and updates. */
export function webhookEndpointToProto(
  row: PublicWebhookEndpoint,
): WebhookEndpoint {
  return {
    $typeName: "openstatus.webhook.v1.WebhookEndpoint" as const,
    id: String(row.id),
    url: row.url,
    description: row.description ?? undefined,
    eventTypes: row.eventTypes,
    status: dbEndpointStatusToProto(row.status),
    disabledReason: row.disabledReason
      ? dbDisabledReasonToProto(row.disabledReason)
      : undefined,
    disabledAt: row.disabledAt?.toISOString(),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

/** With its signing secrets: create, get and rotate. */
export function webhookEndpointWithSecretToProto(
  row: DBWebhookEndpoint,
): WebhookEndpoint {
  return {
    ...webhookEndpointToProto(row),
    secret: row.secret,
    previousSecret: row.previousSecret ?? undefined,
    previousSecretExpiresAt: row.previousSecretExpiresAt?.toISOString(),
  };
}

export function webhookDeliveryToProto(
  row: DBWebhookDelivery,
  eventType: string,
): WebhookDelivery {
  return {
    $typeName: "openstatus.webhook.v1.WebhookDelivery" as const,
    id: String(row.id),
    eventId: String(row.eventId),
    eventType,
    endpointId: String(row.endpointId),
    trigger: dbTriggerToProto(row.trigger),
    status: dbDeliveryStatusToProto(row.status),
    attempts: row.attempts,
    responseStatus: row.responseStatus ?? undefined,
    responseBody: row.responseBody ?? undefined,
    lastError: row.lastError ?? undefined,
    lastAttemptAt: row.lastAttemptAt?.toISOString(),
    completedAt: row.completedAt?.toISOString(),
    createdAt: row.createdAt.toISOString(),
  };
}
