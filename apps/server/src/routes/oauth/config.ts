import {
  type ClientMetadataFetcher,
  resolveOAuthIssuer,
} from "@openstatus/services/oauth";

import { env } from "@/env";

export type OAuthConfig = {
  /** Origin of the authorization server and the `/mcp` resource, no trailing slash. */
  issuer: string;
  /** Origin of the dashboard that serves `/oauth/consent`, no trailing slash. */
  dashboardUrl: string;
  /** URL client id resolver; production leaves it unset, tests stub it. */
  fetchClientMetadata?: ClientMetadataFetcher;
};

const trimSlash = (url: string) => url.replace(/\/+$/, "");

// `skipValidation` in env.ts means zod never runs: defaults do not apply and
// an empty string passes through, so fall back on falsy, not just nullish.
// The issuer resolves through the shared helper so the metadata document,
// authorize errors and the consent redirect's RFC 9207 `iss` all agree.
export function oauthConfigFromEnv(): OAuthConfig {
  const production = env.NODE_ENV === "production";
  return {
    issuer: resolveOAuthIssuer({
      OAUTH_ISSUER: env.OAUTH_ISSUER,
      NODE_ENV: env.NODE_ENV,
    }),
    dashboardUrl: trimSlash(
      env.DASHBOARD_URL ||
        (production ? "https://app.openstatus.dev" : "http://localhost:3001"),
    ),
  };
}
