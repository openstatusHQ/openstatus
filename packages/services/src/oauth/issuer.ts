/**
 * Issuer origin of the authorization server and thus of every RFC 8707
 * resource id. Shared by apps/server's OAuthConfig and the tRPC mobile
 * guard so both derive the same audience from the same env.
 * `skipValidation` in consumer env schemas means defaults do not apply and
 * an empty string passes through, so fall back on falsy, not just nullish.
 */
export function issuerFromEnv(env = process.env): string {
  const production = env.NODE_ENV === "production";
  const issuer =
    env.OAUTH_ISSUER ||
    (production ? "https://api.openstatus.dev" : "http://localhost:3000");
  return issuer.replace(/\/+$/, "");
}
