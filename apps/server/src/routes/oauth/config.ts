import type { ClientMetadataFetcher } from "@openstatus/services/oauth";
import { issuerFromEnv } from "@openstatus/services/oauth";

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

export function oauthConfigFromEnv(): OAuthConfig {
  return {
    issuer: issuerFromEnv(),
    dashboardUrl: trimSlash(
      env.DASHBOARD_URL ||
        (env.NODE_ENV === "production"
          ? "https://app.openstatus.dev"
          : "http://localhost:3001"),
    ),
  };
}
