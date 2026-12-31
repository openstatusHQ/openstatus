import { MOBILE_CALLBACK_PATH } from "./constants";

const trimSlash = (url: string) => url.replace(/\/+$/, "");

/**
 * Origins the OAuth authorization server is deployed at. Shared by
 * apps/server's OAuthConfig and the tRPC mobile gate so every consumer
 * derives the same values from the same env.
 * `skipValidation` in consumer env schemas means defaults do not apply and
 * an empty string passes through, so fall back on falsy, not just nullish.
 */
export function issuerFromEnv(env = process.env): string {
  const production = env.NODE_ENV === "production";
  const issuer =
    env.OAUTH_ISSUER ||
    (production ? "https://api.openstatus.dev" : "http://localhost:3000");
  return trimSlash(issuer);
}

/** Origin of the dashboard that serves `/oauth/consent`, no trailing slash. */
export function dashboardUrlFromEnv(env = process.env): string {
  const production = env.NODE_ENV === "production";
  const url =
    env.DASHBOARD_URL ||
    (production ? "https://app.openstatus.dev" : "http://localhost:3001");
  return trimSlash(url);
}

/** First-party On-Call mobile OAuth callback in the running environment. */
export function mobileCallbackUriFromEnv(env = process.env): string {
  return `${dashboardUrlFromEnv(env)}${MOBILE_CALLBACK_PATH}`;
}
