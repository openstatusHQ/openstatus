import { afterEach, describe, expect, test } from "vitest";

import { getCheckerEndpoint, getCheckerTarget, probeRegion } from "../probe";

const originalFetch = globalThis.fetch;
const originalGcpCheckerUrl = process.env.GCP_CHECKER_URL;

afterEach(() => {
  globalThis.fetch = originalFetch;
  if (originalGcpCheckerUrl === undefined) {
    delete process.env.GCP_CHECKER_URL;
  } else {
    process.env.GCP_CHECKER_URL = originalGcpCheckerUrl;
  }
});

describe("GCP probe routing", () => {
  test("probeRegion routes gcp_* regions to default GCP checker URL with gcp-region header", async () => {
    delete process.env.GCP_CHECKER_URL;

    let capturedUrl = "";
    let capturedHeaders: HeadersInit | undefined;
    globalThis.fetch = (async (
      input: string | URL | Request,
      init?: RequestInit,
    ) => {
      capturedUrl = String(input);
      capturedHeaders = init?.headers;
      return new Response(
        JSON.stringify({
          state: "success",
          status: 200,
          latency: 42,
          timestamp: 1_700_000_000_000,
        }),
        { headers: { "Content-Type": "application/json" } },
      );
    }) as unknown as typeof fetch;

    const result = await probeRegion({
      region: "gcp_me-central1",
      url: "https://example.com",
      method: "GET",
      headers: undefined,
      body: undefined,
      cronSecret: "secret",
    });

    expect(result.state).toBe("success");
    expect(capturedUrl).toBe(
      "https://gcp-checker.openstatus.dev/ping/gcp_me-central1",
    );
    expect(capturedHeaders).toMatchObject({
      Authorization: "Basic secret",
      "Content-Type": "application/json",
      "gcp-region": "me-central1",
    });
  });

  test("normalizes GCP_CHECKER_URL with or without trailing / or /ping", () => {
    process.env.GCP_CHECKER_URL = "https://custom-gcp.example.com/";
    expect(getCheckerEndpoint("gcp_me-central1")).toEqual({
      endpoint: "https://custom-gcp.example.com/ping/gcp_me-central1",
      regionHeader: { "gcp-region": "me-central1" },
    });

    process.env.GCP_CHECKER_URL = "https://custom-gcp.example.com/ping/";
    expect(getCheckerEndpoint("gcp_me-central1")).toEqual({
      endpoint: "https://custom-gcp.example.com/ping/gcp_me-central1",
      regionHeader: { "gcp-region": "me-central1" },
    });
  });

  test("getCheckerTarget routes all providers for /ping and /checker paths", () => {
    delete process.env.GCP_CHECKER_URL;

    expect(getCheckerTarget("ams", "/ping/ams")).toEqual({
      endpoint: "https://openstatus-checker.fly.dev/ping/ams",
      regionHeader: { "fly-prefer-region": "ams" },
    });
    expect(getCheckerTarget("koyeb_fra", "/checker/http?monitor_id=1")).toEqual(
      {
        endpoint:
          "https://openstatus-checker.koyeb.app/checker/http?monitor_id=1",
        regionHeader: { "X-KOYEB-REGION-OVERRIDE": "fra" },
      },
    );
    expect(
      getCheckerTarget("railway_us-west2", "/checker/tcp?monitor_id=1"),
    ).toEqual({
      endpoint:
        "https://railway-proxy-production-9cb1.up.railway.app/checker/tcp?monitor_id=1",
      regionHeader: { "railway-region": "us-west2" },
    });
    expect(
      getCheckerTarget("gcp_europe-west4", "/checker/http?monitor_id=1", {
        gcpBaseUrl: "https://gcp-override.example.com/ping/",
      }),
    ).toEqual({
      endpoint: "https://gcp-override.example.com/checker/http?monitor_id=1",
      regionHeader: { "gcp-region": "europe-west4" },
    });
  });
});
