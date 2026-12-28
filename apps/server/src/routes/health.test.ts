import { setTimeout as sleep } from "node:timers/promises";

import type { Probe } from "@openstatus/health";
import { describe, expect, test, vi } from "vitest";

import {
  HEALTH_CACHE_FAILURES_MS,
  HEALTH_DEADLINE_MS,
  type ProbeLogFn,
  TURSO_RETRY_DELAY_MS,
  createPingRoute,
} from "./health";

function makeClient(execute: () => Promise<{ rows: unknown[] }>) {
  return { execute };
}

function makeNetworkError(message: string, code: string) {
  const cause = Object.assign(new Error(code), { code });
  return new Error(message, { cause });
}

function makeHttpStatusError(message: string, status: number) {
  const cause = Object.assign(
    new Error(`Server returned HTTP status ${status}`),
    {
      status,
    },
  );
  return new Error(message, { cause });
}

describe("health route constants", () => {
  test("deadline stays under Fly's 5s timeout and failure cache is short", () => {
    expect(HEALTH_DEADLINE_MS).toBe(4_000);
    expect(HEALTH_CACHE_FAILURES_MS).toBe(250);
    expect(TURSO_RETRY_DELAY_MS).toBe(50);
  });
});

describe("createPingRoute", () => {
  test.each([
    ["ECONNRESET", () => makeNetworkError("fetch failed", "ECONNRESET")],
    [
      "UND_ERR_SOCKET",
      () => makeNetworkError("fetch failed", "UND_ERR_SOCKET"),
    ],
    ["HTTP 502", () => makeHttpStatusError("Turso unavailable", 502)],
  ])(
    "retries transient Turso error (%s) once and recovers",
    async (expectedCodeOrStatus, makeErr) => {
      let calls = 0;
      const dbClient = makeClient(async () => {
        calls++;
        if (calls === 1) {
          throw makeErr();
        }
        return { rows: [] };
      });
      const log = vi.fn<ProbeLogFn>();
      const route = createPingRoute({
        dbClient,
        extraProbes: [],
        tursoRetryDelayMs: 1,
        log,
      });

      const res = await route.request("/ping");
      const body = await res.json();

      expect(res.status).toBe(200);
      expect(body.status).toBe("ok");
      expect(calls).toBe(2);
      expect(log).toHaveBeenCalledTimes(1);
      expect(log).toHaveBeenCalledWith(
        "warn",
        "Health probe failed transiently; retrying",
        expect.objectContaining({
          probe: "database",
          critical: true,
          attempt: 1,
        }),
      );
      const loggedError = JSON.stringify(log.mock.calls[0]?.[2]);
      expect(
        expectedCodeOrStatus === "HTTP 502"
          ? loggedError.includes("502")
          : loggedError.includes(expectedCodeOrStatus),
      ).toBe(true);
    },
  );

  test("does not retry non-transient Turso errors and masks public error message", async () => {
    let calls = 0;
    const dbClient = makeClient(async () => {
      calls++;
      throw new Error("HTTP 401 Unauthorized");
    });
    const log = vi.fn<ProbeLogFn>();
    const route = createPingRoute({
      dbClient,
      extraProbes: [],
      tursoRetryDelayMs: 1,
      log,
    });

    const res = await route.request("/ping");
    const body = await res.json();

    expect(res.status).toBe(503);
    expect(body.status).toBe("unhealthy");
    expect(body.checks[0]).toMatchObject({
      name: "database",
      status: "failed",
      critical: true,
      error: "failed",
    });
    expect(calls).toBe(1);
    expect(log).toHaveBeenCalledTimes(1);
    expect(log).toHaveBeenCalledWith(
      "error",
      "Health probe failed",
      expect.objectContaining({
        probe: "database",
        critical: true,
        error: expect.objectContaining({
          name: "Error",
          message: "HTTP 401 Unauthorized",
        }),
      }),
    );
  });

  test("persistent transient Turso error fails after 1 retry, caches briefly, then recovers", async () => {
    let calls = 0;
    const dbClient = makeClient(async () => {
      calls++;
      if (calls <= 2) {
        throw makeNetworkError("fetch failed", "ECONNRESET");
      }
      return { rows: [] };
    });
    const log = vi.fn<ProbeLogFn>();
    const route = createPingRoute({
      dbClient,
      extraProbes: [],
      cacheFailuresMs: 50,
      tursoRetryDelayMs: 5,
      log,
    });

    const first = await route.request("/ping");
    const firstBody = await first.json();
    expect(first.status).toBe(503);
    expect(firstBody.status).toBe("unhealthy");
    expect(calls).toBe(2);
    expect(log).toHaveBeenCalledTimes(2);
    expect(log.mock.calls[0]?.[0]).toBe("warn");
    expect(log.mock.calls[1]?.[0]).toBe("error");

    const second = await route.request("/ping");
    const secondBody = await second.json();
    expect(second.status).toBe(503);
    expect(secondBody.checkedAt).toBe(firstBody.checkedAt);
    expect(calls).toBe(2);

    await sleep(70);

    const third = await route.request("/ping");
    const thirdBody = await third.json();
    expect(third.status).toBe(200);
    expect(thirdBody.status).toBe("ok");
    expect(calls).toBe(3);
  });

  test("caps probe timeout to HEALTH_DEADLINE_MS (4000ms)", async () => {
    let seenTimeoutMs: number | undefined;
    const probe: Probe = {
      name: "timeout-observer",
      critical: false,
      run: async (_signal, ctx) => {
        seenTimeoutMs = ctx.timeoutMs;
      },
    };
    const route = createPingRoute({
      dbClient: makeClient(async () => ({ rows: [] })),
      extraProbes: [probe],
      log: vi.fn<ProbeLogFn>(),
    });

    const res = await route.request("/ping");
    expect(res.status).toBe(200);
    expect(seenTimeoutMs).toBe(4_000);
  });

  test("logs non-critical probe errors while returning 200 degraded with generic public error", async () => {
    const failingProbe: Probe = {
      name: "redis",
      critical: false,
      run: async () => {
        throw new Error("Upstash secret token rejected");
      },
    };
    const log = vi.fn<ProbeLogFn>();
    const route = createPingRoute({
      dbClient: makeClient(async () => ({ rows: [] })),
      extraProbes: [failingProbe],
      log,
    });

    const res = await route.request("/ping");
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.status).toBe("degraded");
    expect(
      body.checks.find((c: { name: string }) => c.name === "redis"),
    ).toMatchObject({
      name: "redis",
      status: "failed",
      critical: false,
      error: "failed",
    });
    expect(log).toHaveBeenCalledTimes(1);
    expect(log).toHaveBeenCalledWith(
      "error",
      "Health probe failed",
      expect.objectContaining({
        probe: "redis",
        critical: false,
        error: expect.objectContaining({
          name: "Error",
          message: "Upstash secret token rejected",
        }),
      }),
    );
  });
});
