import { z } from "zod";

import { SECRET_PREFIX, SECRET_ROTATION_GRACE_SECONDS } from "./constants";

const SECRET_BYTES = 24;

/** `whsec_` and the base64 of 24 bytes: 32 characters, no padding. */
export const webhookSecretSchema = z
  .string()
  .regex(/^whsec_[A-Za-z0-9+/]{32}$/, "must be a webhook secret (whsec_…)");

export function isWebhookSecret(value: string): boolean {
  return webhookSecretSchema.safeParse(value).success;
}

export function toBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary);
}

export function fromBase64(value: string): Uint8Array {
  const binary = atob(value);
  return Uint8Array.from(binary, (c) => c.charCodeAt(0));
}

export function generateSecret(): string {
  const bytes = new Uint8Array(SECRET_BYTES);
  crypto.getRandomValues(bytes);
  return `${SECRET_PREFIX}${toBase64(bytes)}`;
}

/**
 * The HMAC key of a secret: the base64 after `whsec_`. Any whsec_ secret is
 * accepted here, as in the Standard Webhooks libraries; `generateSecret` is
 * what fixes the length.
 */
export function secretKey(secret: string): Uint8Array {
  if (!secret.startsWith(SECRET_PREFIX)) {
    throw new Error("A webhook secret starts with whsec_");
  }
  return fromBase64(secret.slice(SECRET_PREFIX.length));
}

/** The secret fields of an endpoint row. */
export type EndpointSecrets = {
  secret: string;
  previousSecret: string | null;
  previousSecretExpiresAt: Date | null;
};

/** The secrets a delivery is signed with: the current one, then the previous while its grace lasts. */
export function activeSecrets(
  endpoint: EndpointSecrets,
  now: Date = new Date(),
): string[] {
  const secrets = [endpoint.secret];
  if (
    endpoint.previousSecret &&
    endpoint.previousSecretExpiresAt &&
    endpoint.previousSecretExpiresAt.getTime() > now.getTime()
  ) {
    secrets.push(endpoint.previousSecret);
  }
  return secrets;
}

/** The fields a rotation writes: the old secret stays valid for the grace window. */
export function rotateSecret(
  current: string,
  now: Date = new Date(),
): EndpointSecrets {
  return {
    secret: generateSecret(),
    previousSecret: current,
    previousSecretExpiresAt: new Date(
      now.getTime() + SECRET_ROTATION_GRACE_SECONDS * 1000,
    ),
  };
}
