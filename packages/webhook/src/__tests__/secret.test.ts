import { describe, expect, test } from "vitest";

import { SECRET_PREFIX, SECRET_ROTATION_GRACE_SECONDS } from "../constants";
import {
  activeSecrets,
  generateSecret,
  isWebhookSecret,
  rotateSecret,
  secretKey,
} from "../secret";

describe("generateSecret", () => {
  test("is whsec_ and the base64 of 24 random bytes", () => {
    const secret = generateSecret();
    expect(secret).toMatch(/^whsec_[A-Za-z0-9+/]{32}$/);
    expect(secretKey(secret)).toHaveLength(24);
    expect(generateSecret()).not.toBe(secret);
  });
});

describe("isWebhookSecret", () => {
  test("accepts only the generated format", () => {
    expect(isWebhookSecret(generateSecret())).toBe(true);
    // The Standard Webhooks spec's example key, kept apart from the prefix so
    // secret scanners do not read it as a Stripe signing secret.
    const key = "MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw";
    expect(isWebhookSecret(`${SECRET_PREFIX}${key}`)).toBe(true);
    expect(isWebhookSecret(key)).toBe(false);
    expect(isWebhookSecret("whsec_short")).toBe(false);
    expect(isWebhookSecret(`${SECRET_PREFIX}${key.slice(0, -1)}=`)).toBe(false);
  });
});

describe("activeSecrets", () => {
  const now = new Date("2026-12-14T10:00:00Z");

  test("is the current secret alone without a previous one", () => {
    expect(
      activeSecrets(
        { secret: "a", previousSecret: null, previousSecretExpiresAt: null },
        now,
      ),
    ).toEqual(["a"]);
  });

  test("adds the previous secret until it expires", () => {
    const endpoint = {
      secret: "a",
      previousSecret: "b",
      previousSecretExpiresAt: new Date(now.getTime() + 1000),
    };
    expect(activeSecrets(endpoint, now)).toEqual(["a", "b"]);
    expect(activeSecrets(endpoint, endpoint.previousSecretExpiresAt)).toEqual([
      "a",
    ]);
  });
});

describe("rotateSecret", () => {
  test("keeps the old secret for the grace window", () => {
    const now = new Date("2026-12-14T10:00:00Z");
    const old = generateSecret();
    const rotated = rotateSecret(old, now);
    expect(isWebhookSecret(rotated.secret)).toBe(true);
    expect(rotated.secret).not.toBe(old);
    expect(rotated.previousSecret).toBe(old);
    expect(rotated.previousSecretExpiresAt?.getTime()).toBe(
      now.getTime() + SECRET_ROTATION_GRACE_SECONDS * 1000,
    );
  });
});
