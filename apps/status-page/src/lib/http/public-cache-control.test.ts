import { describe, expect, test } from "vitest";

import {
  BADGE_CACHE_CONTROL,
  CRAWLER_CACHE_CONTROL,
  FEED_CACHE_CONTROL,
  badgeCacheControl,
  feedCacheControl,
} from "./public-cache-control";

describe("feedCacheControl", () => {
  test("a public page is cached at the CDN", () => {
    expect(feedCacheControl("public")).toBe(FEED_CACHE_CONTROL);
    expect(FEED_CACHE_CONTROL).toContain("s-maxage=30");
    expect(FEED_CACHE_CONTROL).not.toContain("stale-while-revalidate");
  });

  test.each(["password", "email-domain", "ip-restriction", null, undefined])(
    "a %s page is never cached",
    (accessType) => {
      expect(feedCacheControl(accessType)).toBe("private, no-store");
    },
  );
});

test("robots.txt and the sitemap never outlive their CDN limit", () => {
  expect(CRAWLER_CACHE_CONTROL).toContain("max-age=0, s-maxage=300");
  expect(CRAWLER_CACHE_CONTROL).not.toContain("stale-while-revalidate");
});

describe("badgeCacheControl", () => {
  test("a known status is cached at the CDN", () => {
    expect(badgeCacheControl("operational")).toBe(BADGE_CACHE_CONTROL);
    expect(badgeCacheControl("major_outage")).toBe(BADGE_CACHE_CONTROL);
    expect(BADGE_CACHE_CONTROL).toContain("s-maxage=15");
    expect(BADGE_CACHE_CONTROL).not.toContain("stale-while-revalidate");
  });

  test("the failure fallback is never cached", () => {
    expect(badgeCacheControl("unknown")).toBe("no-store");
  });
});
