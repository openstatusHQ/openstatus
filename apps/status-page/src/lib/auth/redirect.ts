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
  const origin = parseOrigin(base, host);

  let target: URL;
  try {
    target = new URL(url, origin);
  } catch {
    return origin.origin;
  }

  if (target.origin !== origin.origin) return origin.origin;

  return target.toString();
}

function parseOrigin(base: URL, host?: string | null) {
  if (!host) return new URL(base.origin);
  try {
    const parsed = new URL(`${base.protocol}//${host}`);
    // a host header that carries more than a host (e.g. "a.com/x") is malformed
    if (
      parsed.pathname !== "/" ||
      parsed.search ||
      parsed.hash ||
      parsed.username
    ) {
      return new URL(base.origin);
    }
    return new URL(parsed.origin);
  } catch {
    return new URL(base.origin);
  }
}
