import { Code, ConnectError } from "@connectrpc/connect";

export const ErrorReason = {
  ENVIRONMENT_VARIABLE_NOT_FOUND: "ENVIRONMENT_VARIABLE_NOT_FOUND",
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

export function environmentVariableNotFoundError(key: string): ConnectError {
  return createError(
    `The workspace has no environment variable ${key}`,
    Code.NotFound,
    ErrorReason.ENVIRONMENT_VARIABLE_NOT_FOUND,
    { "environment-variable-key": key },
  );
}
