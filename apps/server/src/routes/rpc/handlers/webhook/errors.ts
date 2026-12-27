import { Code, ConnectError } from "@connectrpc/connect";

export const ErrorReason = {
  WEBHOOK_ENDPOINT_NOT_FOUND: "WEBHOOK_ENDPOINT_NOT_FOUND",
  WEBHOOK_DELIVERY_NOT_FOUND: "WEBHOOK_DELIVERY_NOT_FOUND",
  INVALID_ID: "INVALID_ID",
  INVALID_ENUM: "INVALID_ENUM",
  CONFLICTING_FIELDS: "CONFLICTING_FIELDS",
} as const;

export type ErrorReason = (typeof ErrorReason)[keyof typeof ErrorReason];

const DOMAIN = "openstatus.dev";

function createError(
  message: string,
  code: Code,
  reason: ErrorReason,
  metadata?: Record<string, string>,
): ConnectError {
  const headers = new Headers({
    "error-domain": DOMAIN,
    "error-reason": reason,
  });
  if (metadata) {
    for (const [key, value] of Object.entries(metadata)) {
      headers.set(`error-${key}`, value);
    }
  }
  return new ConnectError(message, code, headers);
}

export function webhookEndpointNotFoundError(endpointId: string): ConnectError {
  return createError(
    "Webhook endpoint not found",
    Code.NotFound,
    ErrorReason.WEBHOOK_ENDPOINT_NOT_FOUND,
    { "webhook-endpoint-id": endpointId },
  );
}

export function webhookDeliveryNotFoundError(deliveryId: string): ConnectError {
  return createError(
    "Webhook delivery not found",
    Code.NotFound,
    ErrorReason.WEBHOOK_DELIVERY_NOT_FOUND,
    { "webhook-delivery-id": deliveryId },
  );
}

export function invalidIdError(field: string, value: string): ConnectError {
  return createError(
    `Invalid ${field}: "${value}"`,
    Code.InvalidArgument,
    ErrorReason.INVALID_ID,
    { field },
  );
}

export function invalidEnumError(field: string): ConnectError {
  return createError(
    `Invalid ${field}`,
    Code.InvalidArgument,
    ErrorReason.INVALID_ENUM,
    { field },
  );
}

export function conflictingFieldsError(
  value: string,
  clear: string,
): ConnectError {
  return createError(
    `Set either ${value} or ${clear}, not both`,
    Code.InvalidArgument,
    ErrorReason.CONFLICTING_FIELDS,
  );
}
