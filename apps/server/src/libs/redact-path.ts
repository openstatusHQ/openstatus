/** Heartbeat and ingest URLs carry their token; keep it out of request logs. */
export function redactPathTokens(pathOrUrl: string): string {
  return pathOrUrl
    .replace(/\/heartbeat\/[^/?#]+/, "/heartbeat/[redacted]")
    .replace(/\/ingest\/([^/?#]+)\/[^/?#]+/, "/ingest/$1/[redacted]");
}
