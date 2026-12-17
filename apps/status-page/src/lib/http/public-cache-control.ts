// Feeds and badges are polled every few seconds, so the CDN answers for them.
// No stale window and no browser cache: nothing is served older than the limit.

/** 30s at the CDN. A feed reads the page fresh, so that is its whole lag. */
export const FEED_CACHE_CONTROL = "public, max-age=0, s-maxage=30";

/**
 * 15s at the CDN, on top of the 30s the badge route and the 60s the public API
 * keep a page's status.
 */
export const BADGE_CACHE_CONTROL = "public, max-age=0, s-maxage=15";

/**
 * 5m at the CDN for robots.txt and the sitemap: also how long either can
 * outlive a page being gated or opted out of indexing.
 */
export const CRAWLER_CACHE_CONTROL = "public, max-age=0, s-maxage=300";

/**
 * Cache-Control for a feed. Only a PUBLIC page is edge-cacheable; a gated page
 * (password/email-domain/ip-restriction) must stay `private, no-store`, or the
 * CDN could serve authorized content to an unauthorized request.
 */
export function feedCacheControl(
  accessType: string | null | undefined,
): string {
  return accessType === "public" ? FEED_CACHE_CONTROL : "private, no-store";
}

/**
 * Cache-Control for a badge. The public API answers `unknown` for a gated page,
 * so a known status is always public. A failed lookup is `unknown` too, and a
 * failure must not stick at the CDN.
 */
export function badgeCacheControl(status: string): string {
  return status === "unknown" ? "no-store" : BADGE_CACHE_CONTROL;
}
