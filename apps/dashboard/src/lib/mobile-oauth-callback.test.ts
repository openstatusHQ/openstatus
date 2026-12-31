import { describe, expect, it } from "vitest";

import {
  isMobileOAuthCallbackPath,
  MOBILE_OAUTH_CALLBACK_HEADERS,
  MOBILE_OAUTH_CALLBACK_PATH,
  MOBILE_OAUTH_CALLBACK_REQUEST_HEADER,
} from "./mobile-oauth-callback";

describe("mobile OAuth callback", () => {
  it("recognizes only the public callback route", () => {
    expect(isMobileOAuthCallbackPath("/oauth/mobile/callback")).toBe(true);
    expect(isMobileOAuthCallbackPath("/oauth/mobile/callback/")).toBe(false);
    expect(isMobileOAuthCallbackPath("/oauth/consent")).toBe(false);
  });

  it("sets the callback privacy and framing headers", () => {
    expect(MOBILE_OAUTH_CALLBACK_PATH).toBe("/oauth/mobile/callback");
    expect(MOBILE_OAUTH_CALLBACK_REQUEST_HEADER).toBe(
      "x-openstatus-mobile-oauth-callback",
    );
    expect(MOBILE_OAUTH_CALLBACK_HEADERS).toEqual(
      expect.arrayContaining([
        { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
        { key: "Referrer-Policy", value: "no-referrer" },
        { key: "Cache-Control", value: "no-store" },
      ]),
    );
  });
});
