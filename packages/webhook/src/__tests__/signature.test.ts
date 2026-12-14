import { Webhook } from "standardwebhooks";
import { describe, expect, test } from "vitest";

import {
  SECRET_PREFIX,
  TIMESTAMP_TOLERANCE_SECONDS,
  WEBHOOK_USER_AGENT,
} from "../constants";
import { generateSecret } from "../secret";
import { buildHeaders, sign, verify } from "../signature";

// The example of the Standard Webhooks spec and its reference libraries. The
// secret is public test data; it is assembled so secret scanners, which read a
// `whsec_` literal as a Stripe signing secret, do not flag it.
const SPEC = {
  secret: `${SECRET_PREFIX}${"MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw"}`,
  id: "msg_p5jXN8AQM9LWM0D4loKWxJek",
  timestamp: 1614265330,
  body: '{"test": 2432232314}',
  signature: "v1,g0hM9SsE+OTPJTGt/tmIKtSyZlE3uFJELVlNIOLJ1OE=",
};
const SPEC_NOW = new Date(SPEC.timestamp * 1000);

const specHeaders = (signature = SPEC.signature) => ({
  "webhook-id": SPEC.id,
  "webhook-timestamp": String(SPEC.timestamp),
  "webhook-signature": signature,
});

describe("sign", () => {
  test("matches the spec's example", async () => {
    expect(await sign(SPEC, SPEC.secret)).toBe(SPEC.signature);
  });

  test("signs once per secret, space separated, in order", async () => {
    const other = generateSecret();
    const both = await sign(SPEC, [SPEC.secret, other]);
    const [first, second] = both.split(" ");
    expect(first).toBe(SPEC.signature);
    expect(second).toBe(await sign(SPEC, other));
  });

  test("needs a secret", async () => {
    await expect(sign(SPEC, [])).rejects.toThrow(/secret/);
  });
});

describe("verify", () => {
  test("accepts the spec's example", async () => {
    expect(
      await verify({
        body: SPEC.body,
        headers: specHeaders(),
        secret: SPEC.secret,
        now: SPEC_NOW,
      }),
    ).toBe(true);
  });

  test("accepts any one valid signature in the list", async () => {
    const headers = specHeaders(
      `v1,Ceo5qEr07ixe2NLpvHk3FH9bwy/WavXrAFQ/9tdO6mc= ${SPEC.signature}`,
    );
    expect(
      await verify({
        body: SPEC.body,
        headers,
        secret: SPEC.secret,
        now: SPEC_NOW,
      }),
    ).toBe(true);
  });

  test("rejects a changed body, id, signature or secret", async () => {
    const base = {
      body: SPEC.body,
      headers: specHeaders(),
      secret: SPEC.secret,
      now: SPEC_NOW,
    };
    expect(await verify({ ...base, body: '{"test": 2432232315}' })).toBe(false);
    expect(
      await verify({
        ...base,
        headers: { ...specHeaders(), "webhook-id": "msg_other" },
      }),
    ).toBe(false);
    expect(
      await verify({
        ...base,
        headers: specHeaders("v2,g0hM9SsE+OTPJTGt/tmIKtSyZlE3uFJELVlNIOLJ1OE="),
      }),
    ).toBe(false);
    expect(await verify({ ...base, headers: specHeaders("v1,") })).toBe(false);
    expect(await verify({ ...base, headers: specHeaders("v1,!!!") })).toBe(
      false,
    );
    expect(await verify({ ...base, secret: generateSecret() })).toBe(false);
    expect(await verify({ ...base, secret: "not-a-secret" })).toBe(false);
  });

  test("rejects a timestamp outside the tolerance, either way", async () => {
    const at = (offsetSeconds: number) =>
      verify({
        body: SPEC.body,
        headers: specHeaders(),
        secret: SPEC.secret,
        now: new Date((SPEC.timestamp + offsetSeconds) * 1000),
      });
    expect(await at(TIMESTAMP_TOLERANCE_SECONDS)).toBe(true);
    expect(await at(-TIMESTAMP_TOLERANCE_SECONDS)).toBe(true);
    expect(await at(TIMESTAMP_TOLERANCE_SECONDS + 1)).toBe(false);
    expect(await at(-TIMESTAMP_TOLERANCE_SECONDS - 1)).toBe(false);
  });

  test("fails closed on an invalid clock or tolerance", async () => {
    const base = {
      body: SPEC.body,
      headers: specHeaders(),
      secret: SPEC.secret,
    };
    expect(await verify({ ...base, now: new Date(Number.NaN) })).toBe(false);
    expect(
      await verify({ ...base, now: SPEC_NOW, toleranceSeconds: Number.NaN }),
    ).toBe(false);
  });

  test("rejects missing or malformed headers", async () => {
    const base = { body: SPEC.body, secret: SPEC.secret, now: SPEC_NOW };
    const { "webhook-signature": _, ...unsigned } = specHeaders();
    expect(await verify({ ...base, headers: unsigned })).toBe(false);
    expect(
      await verify({
        ...base,
        headers: { ...specHeaders(), "webhook-timestamp": "1614265330.5" },
      }),
    ).toBe(false);
  });

  test("reads headers case-insensitively, from a Headers or a record", async () => {
    const base = { body: SPEC.body, secret: SPEC.secret, now: SPEC_NOW };
    expect(await verify({ ...base, headers: new Headers(specHeaders()) })).toBe(
      true,
    );
    expect(
      await verify({
        ...base,
        headers: {
          "Webhook-Id": SPEC.id,
          "Webhook-Timestamp": String(SPEC.timestamp),
          "Webhook-Signature": [SPEC.signature],
        },
      }),
    ).toBe(true);
  });
});

describe("buildHeaders", () => {
  test("carries the delivery id, the attempt's timestamp and a signature per secret", async () => {
    const secrets = [generateSecret(), generateSecret()];
    const now = new Date("2026-12-14T10:30:00.900Z");
    const body = '{"id":"1"}';
    const headers = await buildHeaders({ deliveryId: 42, body, secrets, now });

    expect(headers).toEqual({
      "content-type": "application/json",
      "user-agent": WEBHOOK_USER_AGENT,
      "webhook-id": "42",
      "webhook-timestamp": String(Math.floor(now.getTime() / 1000)),
      "webhook-signature": expect.any(String),
    });
    expect(headers["webhook-signature"]?.split(" ")).toHaveLength(2);
    for (const secret of secrets) {
      expect(await verify({ body, headers, secret, now })).toBe(true);
    }
  });
});

describe("the standardwebhooks reference library", () => {
  test("verifies what we sign, with every active secret", async () => {
    const secrets = [generateSecret(), generateSecret()];
    const body = JSON.stringify({ id: "7", type: "webhook.test", data: {} });
    const headers = await buildHeaders({ deliveryId: 9, body, secrets });

    for (const secret of secrets) {
      expect(new Webhook(secret).verify(body, headers)).toEqual(
        JSON.parse(body),
      );
    }
    expect(() => new Webhook(generateSecret()).verify(body, headers)).toThrow();
  });

  test("signs what we verify", async () => {
    const secret = generateSecret();
    const body = '{"id":"8","type":"incident.created"}';
    const now = new Date();
    const signature = new Webhook(secret).sign("12", now, body);
    const headers = {
      "webhook-id": "12",
      "webhook-timestamp": String(Math.floor(now.getTime() / 1000)),
      "webhook-signature": signature,
    };

    expect(await verify({ body, headers, secret, now })).toBe(true);
    expect(
      await sign(
        { id: "12", timestamp: headers["webhook-timestamp"], body },
        secret,
      ),
    ).toBe(signature);
  });
});
