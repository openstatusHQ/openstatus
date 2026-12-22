import { describe, expect, test } from "vitest";

import { verifyRequest } from "../index";
import { hmac } from "./sign";

const rawBody = '{"hello":"world"}';
const secret = "s3cret";

describe("verifyRequest", () => {
  test("token mode always passes", async () => {
    expect(
      await verifyRequest({
        verify: { mode: "token" },
        signingSecret: null,
        headers: {},
        rawBody,
      }),
    ).toEqual({ ok: true });
  });

  describe("header", () => {
    const verify = {
      mode: "header" as const,
      header: "Authorization",
      prefix: "Bearer ",
    };

    test("matches the secret after the prefix", async () => {
      const result = await verifyRequest({
        verify,
        signingSecret: secret,
        headers: { authorization: `Bearer ${secret}` },
        rawBody,
      });
      expect(result.ok).toBe(true);
    });

    test.each([
      ["wrong value", { authorization: "Bearer nope" }],
      ["missing prefix", { authorization: secret }],
      ["missing header", {}],
    ])("rejects %s", async (_, headers) => {
      const result = await verifyRequest({
        verify,
        signingSecret: secret,
        headers,
        rawBody,
      });
      expect(result.ok).toBe(false);
    });

    test("never passes without a secret or header", async () => {
      const noSecret = await verifyRequest({
        verify,
        signingSecret: null,
        headers: { authorization: "Bearer " },
        rawBody,
      });
      const noHeader = await verifyRequest({
        verify: { mode: "header" },
        signingSecret: secret,
        headers: {},
        rawBody,
      });
      expect([noSecret.ok, noHeader.ok]).toEqual([false, false]);
    });
  });

  describe("hmac", () => {
    const verify = { mode: "hmac" as const, header: "x-signature" };

    test("accepts a hex signature in either case", async () => {
      const value = await hmac(secret, rawBody);
      for (const signature of [value, value.toUpperCase()]) {
        const result = await verifyRequest({
          verify,
          signingSecret: secret,
          headers: { "x-signature": signature },
          rawBody,
        });
        expect(result.ok).toBe(true);
      }
    });

    test("accepts base64 with a prefix", async () => {
      const value = await hmac(secret, rawBody, "base64");
      const result = await verifyRequest({
        verify: { ...verify, encoding: "base64", prefix: "sha256=" },
        signingSecret: secret,
        headers: { "x-signature": `sha256=${value}` },
        rawBody,
      });
      expect(result.ok).toBe(true);
    });

    test("rejects a tampered body, a wrong or a missing signature", async () => {
      const value = await hmac(secret, rawBody);
      const cases = [
        { headers: { "x-signature": value }, body: `${rawBody} ` },
        { headers: { "x-signature": "00" }, body: rawBody },
        { headers: {}, body: rawBody },
      ];
      for (const { headers, body } of cases) {
        const result = await verifyRequest({
          verify,
          signingSecret: secret,
          headers,
          rawBody: body,
        });
        expect(result.ok).toBe(false);
      }
    });

    test("never passes without a secret", async () => {
      const result = await verifyRequest({
        verify,
        signingSecret: "",
        headers: { "x-signature": await hmac(secret, rawBody) },
        rawBody,
      });
      expect(result.ok).toBe(false);
    });
  });
});
