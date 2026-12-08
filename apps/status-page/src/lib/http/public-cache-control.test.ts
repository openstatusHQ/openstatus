import { describe, expect, test } from "vitest";

import {
  PUBLIC_CACHE_CONTROL,
  badgeCacheControl,
  feedCacheControl,
} from "./public-cache-control";

describe("feedCacheControl", () => {
  test("a public page is cached at the CDN", () => {
    expect(feedCacheControl("public")).toBe(PUBLIC_CACHE_CONTROL);
    expect(PUBLIC_CACHE_CONTROL).toContain("s-maxage=30");
  });

  test.each(["password", "email-domain", "ip-restriction", null, undefined])(
    "a %s page is never cached",
    (accessType) => {
      expect(feedCacheControl(accessType)).toBe("private, no-store");
    },
  );
});

describe("badgeCacheControl", () => {
  test("a known status is cached at the CDN", () => {
    expect(badgeCacheControl("operational")).toBe(PUBLIC_CACHE_CONTROL);
    expect(badgeCacheControl("major_outage")).toBe(PUBLIC_CACHE_CONTROL);
  });

  test("the failure fallback is never cached", () => {
    expect(badgeCacheControl("unknown")).toBe("no-store");
  });
});
