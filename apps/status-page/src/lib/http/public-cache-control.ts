/** 30s at the CDN: pollers hit feeds and badges every few seconds. */
export const PUBLIC_CACHE_CONTROL =
  "public, max-age=30, s-maxage=30, stale-while-revalidate=60";

/**
 * Cache-Control for a feed. Only a PUBLIC page is edge-cacheable; a gated page
 * (password/email-domain/ip-restriction) must stay `private, no-store`, or the
 * CDN could serve authorized content to an unauthorized request.
 */
export function feedCacheControl(
  accessType: string | null | undefined,
): string {
  return accessType === "public" ? PUBLIC_CACHE_CONTROL : "private, no-store";
}
