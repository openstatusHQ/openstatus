// Feeds and badges are polled every few seconds, so the CDN answers for them.
// No stale window and no browser cache: nothing is served older than the limit.

/** 30s at the CDN. A feed reads the page fresh, so that is its whole lag. */
export const FEED_CACHE_CONTROL = "public, max-age=0, s-maxage=30";

/**
 * 15s at the CDN. A badge's status comes from the public API, which keeps it
 * for another 15s (`PAGE_STATUS_TTL` in apps/server), so 30s in total.
 */
export const BADGE_CACHE_CONTROL = "public, max-age=0, s-maxage=15";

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
 * Cache-Control for a badge. The status comes from the public API, so it is
 * public for any page. `unknown` is also what a failed lookup degrades to, and
 * a failure must not stick at the CDN.
 */
export function badgeCacheControl(status: string): string {
  return status === "unknown" ? "no-store" : BADGE_CACHE_CONTROL;
}
