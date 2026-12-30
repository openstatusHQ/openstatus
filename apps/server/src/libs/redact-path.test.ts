import { expect, test } from "vitest";

import { redactPathTokens } from "./redact-path";

test("redactPathTokens", () => {
  expect(redactPathTokens("https://api.dev/heartbeat/abc123?x=1")).toBe(
    "https://api.dev/heartbeat/[redacted]?x=1",
  );
  expect(redactPathTokens("https://api.dev/ingest/grafana/abc123?x=1")).toBe(
    "https://api.dev/ingest/grafana/[redacted]?x=1",
  );
  expect(redactPathTokens("/ingest/grafana/abc123/")).toBe(
    "/ingest/grafana/[redacted]/",
  );
  expect(redactPathTokens("/v1/monitor")).toBe("/v1/monitor");
});
