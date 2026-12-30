import { describe, expect, it } from "vitest";

import { alertSourceCurl } from "./alert-sources.client";

const url = "https://api.openstatus.dev/ingest/webhook/abc";
const body = '{"title":"It\'s down"}';

describe("alertSourceCurl", () => {
  it("sends the body with the token alone", () => {
    expect(
      alertSourceCurl({ url, verify: { mode: "token" }, headers: {}, body }),
    ).toBe(
      [
        `curl -X POST '${url}'`,
        `  -H 'content-type: application/json'`,
        `  --data '{"title":"It'\\''s down"}'`,
      ].join(" \\\n"),
    );
  });

  it("reads a header secret from the environment and drops the fixture's", () => {
    const curl = alertSourceCurl({
      url,
      verify: { mode: "header", header: "Authorization", prefix: "Bearer " },
      headers: { Authorization: "Bearer fixture", "User-Agent": "test" },
      body,
    });
    expect(curl).toContain(`-H 'user-agent: test'`);
    expect(curl).not.toContain("fixture");
    expect(curl).toContain(
      `-H "authorization: Bearer $OPENSTATUS_SIGNING_SECRET"`,
    );
  });

  it("signs the exact body it sends in hmac mode", () => {
    const curl = alertSourceCurl({
      url,
      verify: { mode: "hmac", header: "X-Signature", encoding: "hex" },
      headers: {},
      body,
    });
    const [assign, sign] = curl.split("\n");
    expect(assign).toBe(`BODY='{"title":"It'\\''s down"}'`);
    expect(sign).toContain(
      `openssl dgst -sha256 -hmac "$OPENSTATUS_SIGNING_SECRET" -hex`,
    );
    expect(curl).toContain(`-H "x-signature: $SIGNATURE"`);
    expect(curl).toContain(`--data "$BODY"`);
  });
});
