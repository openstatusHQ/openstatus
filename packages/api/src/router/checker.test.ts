import { afterEach, describe, expect, test } from "vitest";

import {
  loadTestVariables,
  resolveCheckerRequest,
  testGrpc,
  testHttp,
  testTcp,
} from "./checker";

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

/** Stub the checker with one canned JSON body. */
function stubChecker(body: unknown) {
  globalThis.fetch = (() =>
    Promise.resolve(
      new Response(JSON.stringify(body), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    )) as typeof globalThis.fetch;
}

/** Make the checker fetch reject, e.g. with the AbortSignal.timeout error. */
function stubCheckerRejects(error: unknown) {
  globalThis.fetch = (() => Promise.reject(error)) as typeof globalThis.fetch;
}

/** Count console.error calls while `fn` runs, then restore. */
async function countErrors(fn: () => Promise<unknown>): Promise<number> {
  const origError = console.error;
  let count = 0;
  console.error = () => {
    count++;
  };
  try {
    await fn().catch(() => {});
  } finally {
    console.error = origError;
  }
  return count;
}

const timing = {
  dnsStart: 1,
  dnsDone: 2,
  connectStart: 2,
  connectDone: 3,
  tlsHandshakeStart: 3,
  tlsHandshakeDone: 4,
  firstByteStart: 4,
  firstByteDone: 5,
  transferStart: 5,
  transferDone: 6,
};

describe("testHttp", () => {
  const input = {
    url: "https://example.com",
    method: "GET" as const,
    region: "ams" as const,
    assertions: [],
  };

  test("accepts a 2XX response", async () => {
    stubChecker({
      status: 200,
      latency: 5,
      headers: {},
      timestamp: 1_700_000_000_000,
      timing,
      region: "ams",
    });

    const result = await testHttp(input);
    expect(result.state).toBe("success");
  });

  test("maps the unreachable shape to its error message without logging", async () => {
    // `checker.Http` answers 200 with `error` set and status/headers omitted.
    stubChecker({
      error: "Timeout after 45000 ms",
      latency: 45000,
      timestamp: 1_700_000_000_000,
      timing,
      region: "ams",
    });

    await expect(testHttp(input)).rejects.toThrow("Timeout after 45000 ms");
    expect(await countErrors(() => testHttp(input))).toBe(0);
  });

  test("does not log a failed assertion", async () => {
    stubChecker({
      status: 500,
      latency: 5,
      headers: {},
      timestamp: 1_700_000_000_000,
      timing,
      region: "ams",
    });

    await expect(testHttp(input)).rejects.toThrow("Assertion error");
    expect(await countErrors(() => testHttp(input))).toBe(0);
  });

  test("maps a checker timeout to BAD_REQUEST without logging", async () => {
    stubCheckerRejects(new DOMException("timed out", "TimeoutError"));

    const error = await testHttp(input).catch((e) => e);
    expect(error.code).toBe("BAD_REQUEST");
    expect(await countErrors(() => testHttp(input))).toBe(0);
  });

  test("still logs an unexpected failure", async () => {
    stubCheckerRejects(new TypeError("fetch failed"));

    const error = await testHttp(input).catch((e) => e);
    expect(error.code).toBe("INTERNAL_SERVER_ERROR");
    expect(await countErrors(() => testHttp(input))).toBe(1);
  });
});

describe("testTcp", () => {
  const input = { url: "example.com:443", region: "ams" as const };

  test("does not log an unreachable target", async () => {
    stubChecker({ message: "uri not reachable" });

    await expect(testTcp(input)).rejects.toThrow("uri not reachable");
    expect(await countErrors(() => testTcp(input))).toBe(0);
  });
});

/**
 * The shape GRPCHandlerRegion returns for a completed RPC. `state` is absent —
 * the handler never sends it — so grpcOutput prefaults it to "success".
 */
function completedResponse(
  overrides: Record<string, unknown>,
): Record<string, unknown> {
  return {
    jobType: "grpc",
    region: "ams",
    timestamp: 1_700_000_000_000,
    timing: {
      dnsStart: 1,
      dnsDone: 2,
      connectStart: 2,
      connectDone: 3,
      tlsHandshakeStart: 3,
      tlsHandshakeDone: 4,
      firstByteStart: 4,
      firstByteDone: 5,
      transferStart: 5,
      transferDone: 6,
    },
    latency: 5,
    completed: true,
    ...overrides,
  };
}

describe("testGrpc", () => {
  test("accepts a SERVING target", async () => {
    // `error` is omitempty in Go, so a healthy check omits it entirely.
    stubChecker(completedResponse({ servingStatus: "SERVING" }));

    const result = await testGrpc({
      url: "api.example.com:443",
      tls: "tls",
      region: "ams",
    });
    expect(result.state).toBe("success");
  });

  test("rejects a completed check that answered NOT_SERVING", async () => {
    stubChecker(
      completedResponse({
        servingStatus: "NOT_SERVING",
        error: 1,
        errorMessage: "service reports NOT_SERVING",
      }),
    );

    await expect(
      testGrpc({ url: "api.example.com:443", tls: "tls", region: "ams" }),
    ).rejects.toThrow("service reports NOT_SERVING");
  });

  test("rejects a server with no health service", async () => {
    stubChecker(
      completedResponse({
        error: 1,
        errorMessage: "server does not implement grpc.health.v1.Health",
      }),
    );

    await expect(
      testGrpc({ url: "api.example.com:443", tls: "tls", region: "ams" }),
    ).rejects.toThrow("does not implement");
  });

  test("falls back to the serving status when no message is sent", async () => {
    stubChecker(
      completedResponse({ servingStatus: "SERVICE_UNKNOWN", error: 1 }),
    );

    await expect(
      testGrpc({ url: "api.example.com:443", tls: "tls", region: "ams" }),
    ).rejects.toThrow("SERVICE_UNKNOWN");
  });

  test("still rejects a transport failure", async () => {
    // The only shape that carries `state` explicitly.
    stubChecker({ message: "uri not reachable" });

    await expect(
      testGrpc({ url: "api.example.com:443", tls: "tls", region: "ams" }),
    ).rejects.toThrow("uri not reachable");
  });
});
describe("provider routing", () => {
  test("routes testHttp and testTcp with gcp_* region to GCP checker endpoint and gcp-region header", async () => {
    const captured: Array<{ url: string; headers: HeadersInit | undefined }> =
      [];

    globalThis.fetch = ((input: string | URL | Request, init?: RequestInit) => {
      captured.push({ url: String(input), headers: init?.headers });
      if (String(input).includes("/ping/")) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              status: 200,
              latency: 5,
              headers: {},
              timestamp: 1_700_000_000_000,
              timing,
              region: "gcp_me-central1",
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          ),
        );
      }
      return Promise.resolve(
        new Response(
          JSON.stringify({
            jobType: "tcp",
            region: "gcp_me-central1",
            timestamp: 1_700_000_000_000,
            timing: { tcpStart: 1, tcpDone: 6 },
            latency: 5,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      );
    }) as typeof globalThis.fetch;

    const httpResult = await testHttp({
      url: "https://example.com",
      method: "GET",
      region: "gcp_me-central1",
      assertions: [],
    });
    expect(httpResult.state).toBe("success");

    const tcpResult = await testTcp({
      url: "example.com:443",
      region: "gcp_me-central1",
    });
    expect(tcpResult.state).toBe("success");

    const expectedHttp = resolveCheckerRequest(
      "gcp_me-central1",
      "/ping/gcp_me-central1",
    );
    const expectedTcp = resolveCheckerRequest(
      "gcp_me-central1",
      "/tcp/gcp_me-central1",
    );

    expect(captured).toHaveLength(2);
    expect(captured[0]?.url).toBe(expectedHttp.endpoint);
    expect(captured[0]?.headers).toMatchObject(expectedHttp.regionHeader);
    expect(captured[1]?.url).toBe(expectedTcp.endpoint);
    expect(captured[1]?.headers).toMatchObject(expectedTcp.regionHeader);
  });
});

describe("resolveCheckerRequest", () => {
  test("routes GCP region to default cloud GCP checker when SELF_HOST is false", () => {
    expect(
      resolveCheckerRequest("gcp_me-central1", "/ping/gcp_me-central1", {
        checkerUrl: "https://openstatus-checker.fly.dev",
        gcpCheckerUrl: undefined,
        selfHost: false,
      }),
    ).toEqual({
      endpoint: "https://gcp-checker.openstatus.dev/ping/gcp_me-central1",
      regionHeader: { "gcp-region": "me-central1" },
    });
  });

  test("preserves GCP and provider routing when a custom CHECKER_URL is set without SELF_HOST", () => {
    expect(
      resolveCheckerRequest("ams", "/ping/ams", {
        checkerUrl: "https://custom-fly.example.com/",
        gcpCheckerUrl: "https://custom-gcp.example.com/",
        selfHost: false,
      }),
    ).toEqual({
      endpoint: "https://custom-fly.example.com/ping/ams",
      regionHeader: { "fly-prefer-region": "ams" },
    });

    expect(
      resolveCheckerRequest("gcp_me-central1", "/ping/gcp_me-central1", {
        checkerUrl: "https://custom-fly.example.com/",
        gcpCheckerUrl: "https://custom-gcp.example.com/",
        selfHost: false,
      }),
    ).toEqual({
      endpoint: "https://custom-gcp.example.com/ping/gcp_me-central1",
      regionHeader: { "gcp-region": "me-central1" },
    });
  });

  test("routes all regions through custom CHECKER_URL when SELF_HOST is true and GCP_CHECKER_URL is unset", () => {
    expect(
      resolveCheckerRequest("gcp_me-central1", "/ping/gcp_me-central1", {
        checkerUrl: "http://checker:8080/",
        gcpCheckerUrl: undefined,
        selfHost: true,
      }),
    ).toEqual({
      endpoint: "http://checker:8080/ping/gcp_me-central1",
      regionHeader: { "fly-prefer-region": "gcp_me-central1" },
    });
  });

  test("uses explicit GCP_CHECKER_URL when SELF_HOST is true and GCP_CHECKER_URL is configured", () => {
    expect(
      resolveCheckerRequest("gcp_me-central1", "/ping/gcp_me-central1", {
        checkerUrl: "http://checker:8080",
        gcpCheckerUrl: "https://gcp.internal/",
        selfHost: true,
      }),
    ).toEqual({
      endpoint: "https://gcp.internal/ping/gcp_me-central1",
      regionHeader: { "gcp-region": "me-central1" },
    });
  });
});

describe("environment variables in a test", () => {
  const success = {
    status: 200,
    latency: 5,
    headers: {},
    timestamp: 1_700_000_000_000,
    timing,
    region: "ams",
  };

  /** Stub the checker and record each request body it is sent. */
  function recordChecker(body: unknown) {
    const sent: Record<string, unknown>[] = [];
    globalThis.fetch = ((_url: string | URL | Request, init?: RequestInit) => {
      sent.push(JSON.parse(String(init?.body ?? "{}")));
      return Promise.resolve(
        new Response(JSON.stringify(body), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      );
    }) as typeof globalThis.fetch;
    return sent;
  }

  const variables = {
    HOST: "api.example.com",
    TOKEN: "t0ken",
    PRIVATE: "127.0.0.1",
    SELF: "www.openstatus.dev",
  };

  test("probes the url, header values and body resolved", async () => {
    const sent = recordChecker(success);
    await testHttp(
      {
        url: "https://{{HOST}}/health",
        method: "POST",
        headers: [{ key: "Authorization", value: "Bearer {{TOKEN}}" }],
        body: '{"token":"{{TOKEN}}","x":"{{MISSING}}"}',
        region: "ams",
        assertions: [],
      },
      variables,
    );
    expect(sent).toEqual([
      {
        url: "https://api.example.com/health",
        method: "POST",
        headers: { Authorization: "Bearer t0ken" },
        body: '{"token":"t0ken","x":"{{MISSING}}"}',
      },
    ]);
  });

  test("refuses an unknown key in the url without probing", async () => {
    const sent = recordChecker(success);
    await expect(
      testHttp(
        {
          url: "https://{{HOST}}/{{MISSING}}/{{ALSO_MISSING}}",
          method: "GET",
          region: "ams",
          assertions: [],
        },
        variables,
      ),
    ).rejects.toMatchObject({
      code: "BAD_REQUEST",
      message: "Unknown environment variables: MISSING, ALSO_MISSING",
    });
    await expect(
      testHttp({
        url: "https://{{HOST}}/",
        method: "GET",
        region: "ams",
        assertions: [],
      }),
    ).rejects.toMatchObject({
      message: "Unknown environment variable: HOST",
    });
    expect(sent).toHaveLength(0);
  });

  test("refuses a templated url that resolves to a private or self address", async () => {
    const sent = recordChecker(success);
    await expect(
      testHttp(
        {
          url: "http://{{PRIVATE}}/admin",
          method: "GET",
          region: "ams",
          assertions: [],
        },
        variables,
      ),
    ).rejects.toMatchObject({
      code: "BAD_REQUEST",
      message: "URL must not target private or internal addresses",
    });
    await expect(
      testHttp(
        {
          url: "https://{{SELF}}/",
          method: "GET",
          region: "ams",
          assertions: [],
        },
        variables,
      ),
    ).rejects.toMatchObject({ message: "Self-requests are not allowed" });
    expect(sent).toHaveLength(0);
  });

  test("resolves the target of the other job types", async () => {
    const tcp = recordChecker({
      state: "success",
      region: "ams",
      timestamp: 1_700_000_000_000,
      timing: { tcpStart: 1, tcpDone: 2 },
      latency: 1,
    });
    await expect(
      testTcp({ url: "{{HOST}}:443", region: "ams" }, variables),
    ).resolves.toMatchObject({ state: "success" });
    expect(tcp[0]).toEqual({ uri: "api.example.com:443" });

    const grpc = recordChecker(completedResponse({ servingStatus: "SERVING" }));
    await expect(
      testGrpc(
        {
          url: "{{HOST}}:443",
          tls: "tls",
          headers: [{ key: "x-token", value: "{{TOKEN}}" }],
          region: "ams",
        },
        variables,
      ),
    ).resolves.toMatchObject({ state: "success" });
    expect(grpc[0]).toMatchObject({
      uri: "api.example.com:443",
      headers: { "x-token": "t0ken" },
    });

    await expect(
      testTcp({ url: "{{MISSING}}:443", region: "ams" }, variables),
    ).rejects.toMatchObject({
      message: "Unknown environment variable: MISSING",
    });
  });

  test("loads nothing when no text has a placeholder", async () => {
    await expect(
      loadTestVariables(1, ["https://example.com/{{", undefined, "{{ 1x }}"]),
    ).resolves.toBeNull();
  });
});
