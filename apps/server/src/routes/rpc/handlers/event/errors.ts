import { Code, ConnectError } from "@connectrpc/connect";

export const ErrorReason = {
  EVENT_NOT_FOUND: "EVENT_NOT_FOUND",
  INVALID_ID: "INVALID_ID",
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

export function eventNotFoundError(eventId: string): ConnectError {
  return createError(
    "Event not found",
    Code.NotFound,
    ErrorReason.EVENT_NOT_FOUND,
    { "event-id": eventId },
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
