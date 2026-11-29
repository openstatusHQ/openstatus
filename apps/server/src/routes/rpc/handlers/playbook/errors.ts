import { Code, ConnectError } from "@connectrpc/connect";

export const ErrorReason = {
  PLAYBOOK_NOT_FOUND: "PLAYBOOK_NOT_FOUND",
  PLAYBOOK_ID_INVALID: "PLAYBOOK_ID_INVALID",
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

export function playbookNotFoundError(ref: {
  slug?: string;
  id?: number;
}): ConnectError {
  return createError(
    ref.id === undefined
      ? `The workspace has no ${ref.slug} playbook`
      : `The workspace has no playbook with id ${ref.id}`,
    Code.NotFound,
    ErrorReason.PLAYBOOK_NOT_FOUND,
    ref.id === undefined
      ? { "playbook-slug": ref.slug ?? "" }
      : { "playbook-id": String(ref.id) },
  );
}

export function playbookIdInvalidError(id: string): ConnectError {
  return createError(
    `Invalid playbook id: ${id}`,
    Code.InvalidArgument,
    ErrorReason.PLAYBOOK_ID_INVALID,
    { "playbook-id": id },
  );
}
