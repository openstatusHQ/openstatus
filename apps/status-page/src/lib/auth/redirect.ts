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
    return origin.toString();
  }

  if (target.origin !== origin.origin) return origin.toString();

  return target.toString();
}

function parseOrigin(base: URL, host?: string | null) {
  // proxy chains append to x-forwarded-host; the first entry is the client-facing host
  const first = host?.split(",")[0]?.trim();
  if (!first) return new URL(base.origin);
  try {
    const parsed = new URL(`${base.protocol}//${first}`);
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
