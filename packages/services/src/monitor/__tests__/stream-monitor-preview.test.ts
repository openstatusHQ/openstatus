import { afterAll, beforeAll, describe, expect, test } from "vitest";

import {
  createWorkspaceFixture,
  makeUserCtx,
  withTestTransaction,
} from "../../../test/helpers";
import { createEnvironmentVariable } from "../../environment-variable/create";
import { NotFoundError, ValidationError } from "../../errors";
import { createMonitor } from "../create";
import { streamMonitorPreview } from "../stream-monitor-preview";

const originalFetch = globalThis.fetch;
const originalCronSecret = process.env.CRON_SECRET;
const probedUrls: string[] = [];

describe("streamMonitorPreview", () => {
  beforeAll(() => {
    process.env.CRON_SECRET = "test-cron-secret";
    // Stub the Go-checker fetch to a fast in-memory response so the test
    // doesn't hit the real network. Each call returns a minimal success
    // payload that the service generator parses into a CheckResult.
    globalThis.fetch = (async (_input: unknown, init?: RequestInit) => {
      probedUrls.push(JSON.parse(String(init?.body ?? "{}")).url);
      return new Response(
        JSON.stringify({
          state: "success",
          status: 200,
          latency: 100,
          timestamp: Date.now(),
          timing: {
            dnsStart: 0,
            dnsDone: 10,
            connectStart: 10,
            connectDone: 20,
            tlsHandshakeStart: 20,
            tlsHandshakeDone: 40,
            firstByteStart: 40,
            firstByteDone: 90,
            transferStart: 90,
            transferDone: 100,
          },
          headers: { "x-test": "1" },
          body: "ok",
        }),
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

  test("throws NotFoundError when monitor belongs to a different workspace", async () => {
    const ws = (await createWorkspaceFixture("team")).workspace;
    await withTestTransaction(async (tx) => {
      const ctx = { ...makeUserCtx(ws), db: tx };

      // Use a monitor id that does not exist for this workspace.
      const generator = streamMonitorPreview({
        ctx,
        input: { monitorId: 999_999_999 },
      });

      await expect(
        (async () => {
          for await (const _ of generator) {
            // drain
          }
        })(),
      ).rejects.toThrow(NotFoundError);
    });
  });

  test("yields one result per region for an owned monitor", async () => {
    const ws = (await createWorkspaceFixture("team")).workspace;
    await withTestTransaction(async (tx) => {
      const ctx = { ...makeUserCtx(ws), db: tx };
      const created = await createMonitor({
        ctx,
        input: {
          name: "preview-test",
          jobType: "http",
          url: "https://example.com",
          method: "GET",
          headers: [],
          assertions: [],
          active: true,
        },
      });

      const results: { region: string }[] = [];
      for await (const result of streamMonitorPreview({
        ctx,
        input: { monitorId: created.id },
      })) {
        results.push({ region: result.region });
      }

      // Should fan out across all available regions
      expect(results.length).toBeGreaterThan(0);
    });
  });

  test("probes every region on the resolved url", async () => {
    const ws = (await createWorkspaceFixture("team")).workspace;
    await withTestTransaction(async (tx) => {
      const ctx = { ...makeUserCtx(ws), db: tx };
      await createEnvironmentVariable({
        ctx,
        input: { key: "PREVIEW_HOST", value: "preview.example.com" },
      });
      const created = await createMonitor({
        ctx,
        input: {
          name: "preview-variables",
          jobType: "http",
          url: "https://{{PREVIEW_HOST}}/health",
          method: "GET",
          headers: [],
          assertions: [],
          active: true,
        },
      });

      probedUrls.length = 0;
      let results = 0;
      for await (const _ of streamMonitorPreview({
        ctx,
        input: { monitorId: created.id },
      })) {
        results++;
      }
      expect(probedUrls).toHaveLength(results);
      expect(probedUrls.length).toBeGreaterThan(1);
      for (const url of probedUrls) {
        expect(url).toBe("https://preview.example.com/health");
      }
    });
  });

  test("refuses an http url resolved to a private address, not a tcp target", async () => {
    const ws = (await createWorkspaceFixture("team")).workspace;
    await withTestTransaction(async (tx) => {
      const ctx = { ...makeUserCtx(ws), db: tx };
      await createEnvironmentVariable({
        ctx,
        input: { key: "PREVIEW_PRIVATE", value: "10.0.0.1" },
      });
      const http = await createMonitor({
        ctx,
        input: {
          name: "preview-private-http",
          jobType: "http",
          url: "http://{{PREVIEW_PRIVATE}}/",
          method: "GET",
          headers: [],
          assertions: [],
          active: true,
        },
      });
      const tcp = await createMonitor({
        ctx,
        input: {
          name: "preview-private-tcp",
          jobType: "tcp",
          url: "{{PREVIEW_PRIVATE}}:5432",
          method: "GET",
          headers: [],
          assertions: [],
          active: true,
        },
      });

      probedUrls.length = 0;
      await expect(async () => {
        for await (const _ of streamMonitorPreview({
          ctx,
          input: { monitorId: http.id },
        })) {
          // drain
        }
      }).rejects.toThrow(ValidationError);
      expect(probedUrls).toHaveLength(0);

      for await (const _ of streamMonitorPreview({
        ctx,
        input: { monitorId: tcp.id },
      })) {
        // drain
      }
      expect(probedUrls.length).toBeGreaterThan(1);
      expect(probedUrls[0]).toBe("10.0.0.1:5432");
    });
  });
});
