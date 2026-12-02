/**
 * Resolves an Auth.js redirect target, keeping it on the origin that served the request.
 */
export function resolveRedirect({
  url,
  baseUrl,
  host,
}: {
  url: string;
  baseUrl: string;
  host?: string | null;
}) {
  const base = new URL(baseUrl);
  const origin = host ? `${base.protocol}//${host}` : base.origin;

  let target: URL;
  try {
    target = new URL(url, origin);
  } catch {
    return origin;
  }

  if (target.protocol !== "http:" && target.protocol !== "https:") {
    return origin;
  }

  const allowedHosts = new Set([base.host, host].filter(Boolean));
  if (!allowedHosts.has(target.host)) return origin;

  return target.toString();
}
