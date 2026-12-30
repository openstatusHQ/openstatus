import { afterAll, beforeAll, describe, expect, test } from "vitest";

import {
  createWorkspaceFixture,
  makeApiKeyCtx,
  makeUserCtx,
  withTestTransaction,
} from "../../../test/helpers";
import { createEnvironmentVariable } from "../../environment-variable/create";
import { ForbiddenError, NotFoundError, ValidationError } from "../../errors";
import type { Workspace } from "../../types";
import { createMonitor } from "../create";
import { firstRegion, runMonitorCheck } from "../run-check";

const originalFetch = globalThis.fetch;
const originalCronSecret = process.env.CRON_SECRET;

let workspace: Workspace;
const probed: string[] = [];
const probedBodies: unknown[] = [];

beforeAll(async () => {
  workspace = (await createWorkspaceFixture("team")).workspace;
  process.env.CRON_SECRET = "test-cron-secret";
  // Record the checker endpoint instead of hitting the network.
  globalThis.fetch = (async (
    input: string | URL | Request,
    init?: RequestInit,
  ) => {
    probed.push(String(input));
    probedBodies.push(JSON.parse(String(init?.body ?? "null")));
    return new Response(
      JSON.stringify({ state: "success", status: 200, latency: 120 }),
      { headers: { "Content-Type": "application/json" } },
    );
  }) as unknown as typeof fetch;
});

afterAll(() => {
  globalThis.fetch = originalFetch;
  if (originalCronSecret === undefined) {
    process.env.CRON_SECRET = undefined;
  } else {
    process.env.CRON_SECRET = originalCronSecret;
  }
});

describe("firstRegion", () => {
  test("reads the first stored code", () => {
    expect(firstRegion("ams,fra")).toBe("ams");
    expect(firstRegion(" iad ")).toBe("iad");
    expect(firstRegion("")).toBeUndefined();
    expect(firstRegion(null)).toBeUndefined();
  });
});

describe("runMonitorCheck", () => {
  test("rejects read-only actor before touching the DB", async () => {
    await expect(
      runMonitorCheck({
        ctx: makeApiKeyCtx(workspace, {
          keyId: "ro",
          scopes: ["monitors:read"],
        }),
        input: { monitorId: 1 },
      }),
    ).rejects.toThrow(ForbiddenError);
  });

  test("throws NotFoundError for a monitor outside the workspace", async () => {
    await withTestTransaction(async (tx) => {
      const ctx = { ...makeUserCtx(workspace), db: tx };
      await expect(
        runMonitorCheck({ ctx, input: { monitorId: 999_999_999 } }),
      ).rejects.toThrow(NotFoundError);
    });
  });

  test("probes the first configured region, or the requested one", async () => {
    await withTestTransaction(async (tx) => {
      const ctx = { ...makeUserCtx(workspace), db: tx };
      const created = await createMonitor({
        ctx,
        input: {
          name: "run-check",
          jobType: "http",
          url: "https://example.com",
          method: "GET",
          headers: [],
          assertions: [],
          active: true,
          regions: ["ams", "fra"],
        },
      });

      probed.length = 0;
      const first = await runMonitorCheck({
        ctx,
        input: { monitorId: created.id },
      });
      expect(first).toMatchObject({
        state: "success",
        region: "ams",
        status: 200,
        latency: 120,
      });
      expect(probed).toHaveLength(1);
      expect(probed[0]).toContain("/ams");

      const second = await runMonitorCheck({
        ctx,
        input: { monitorId: created.id, region: "fra" },
      });
      expect(second?.region).toBe("fra");
    });
  });

  test("returns null for non-http monitors without probing", async () => {
    await withTestTransaction(async (tx) => {
      const ctx = { ...makeUserCtx(workspace), db: tx };
      const created = await createMonitor({
        ctx,
        input: {
          name: "run-check-tcp",
          jobType: "tcp",
          url: "example.com:443",
          method: "GET",
          headers: [],
          assertions: [],
          active: true,
        },
      });
      probed.length = 0;
      await expect(
        runMonitorCheck({ ctx, input: { monitorId: created.id } }),
      ).resolves.toBeNull();
      expect(probed).toHaveLength(0);
    });
  });

  test("probes with the workspace's variables resolved, the stored row untouched", async () => {
    await withTestTransaction(async (tx) => {
      const ctx = { ...makeUserCtx(workspace), db: tx };
      await createEnvironmentVariable({
        ctx,
        input: { key: "RUN_CHECK_HOST", value: "api.example.com" },
      });
      await createEnvironmentVariable({
        ctx,
        input: { key: "RUN_CHECK_TOKEN", value: "secret-token" },
      });
      const created = await createMonitor({
        ctx,
        input: {
          name: "run-check-variables",
          jobType: "http",
          url: "https://{{RUN_CHECK_HOST}}/health",
          method: "POST",
          headers: [
            { key: "Authorization", value: "Bearer {{RUN_CHECK_TOKEN}}" },
          ],
          body: '{"token":"{{RUN_CHECK_TOKEN}}","missing":"{{RUN_CHECK_UNKNOWN}}"}',
          assertions: [],
          active: true,
          regions: ["ams"],
        },
      });

      probedBodies.length = 0;
      await runMonitorCheck({ ctx, input: { monitorId: created.id } });
      expect(probedBodies[0]).toMatchObject({
        url: "https://api.example.com/health",
        headers: { Authorization: "Bearer secret-token" },
        body: '{"token":"secret-token","missing":"{{RUN_CHECK_UNKNOWN}}"}',
      });
      expect(created.url).toBe("https://{{RUN_CHECK_HOST}}/health");
    });
  });

  test("refuses a value that points the url at a private address or openstatus", async () => {
    await withTestTransaction(async (tx) => {
      const ctx = { ...makeUserCtx(workspace), db: tx };
      await createEnvironmentVariable({
        ctx,
        input: { key: "RUN_CHECK_PRIVATE", value: "169.254.169.254" },
      });
      await createEnvironmentVariable({
        ctx,
        input: { key: "RUN_CHECK_SELF", value: "www.openstatus.dev" },
      });
      for (const key of ["RUN_CHECK_PRIVATE", "RUN_CHECK_SELF"]) {
        const created = await createMonitor({
          ctx,
          input: {
            name: `run-check-refused-${key}`,
            jobType: "http",
            url: `https://{{${key}}}/health`,
            method: "GET",
            assertions: [],
            active: true,
            regions: ["ams"],
          },
        });

        probed.length = 0;
        await expect(
          runMonitorCheck({ ctx, input: { monitorId: created.id } }),
        ).rejects.toThrow(ValidationError);
        expect(probed).toHaveLength(0);
      }
    });
  });
});
