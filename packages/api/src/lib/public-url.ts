import { env } from "../env";

/** The public API origin that heartbeat pings and alert sources are sent to. */
function apiBaseUrl(): string {
  return (
    env.HEARTBEAT_PING_BASE_URL ??
    (env.NODE_ENV === "production"
      ? "https://api.openstatus.dev"
      : "http://localhost:3000")
  );
}

export function heartbeatPingUrl(token: string): string {
  return `${apiBaseUrl()}/heartbeat/${token}`;
}

export function alertSourceIngestUrl(kind: string, token: string): string {
  return `${apiBaseUrl()}/ingest/${kind}/${token}`;
}
