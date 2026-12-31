import type { ClientMetadataFetcher } from "@openstatus/services/oauth";
import { dashboardUrlFromEnv, issuerFromEnv } from "@openstatus/services/oauth";

export type OAuthConfig = {
  /** Origin of the authorization server and the `/mcp` resource, no trailing slash. */
  issuer: string;
  /** Origin of the dashboard that serves `/oauth/consent`, no trailing slash. */
  dashboardUrl: string;
  /** URL client id resolver; production leaves it unset, tests stub it. */
  fetchClientMetadata?: ClientMetadataFetcher;
};

export function oauthConfigFromEnv(): OAuthConfig {
  return {
    issuer: issuerFromEnv(),
    dashboardUrl: dashboardUrlFromEnv(),
  };
}
