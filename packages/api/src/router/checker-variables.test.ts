import { db, eq } from "@openstatus/db";
import { environmentVariable, monitor } from "@openstatus/db/src/schema";
import { allPlans } from "@openstatus/db/src/schema/plan/config";
import { createTestWorkspace } from "@openstatus/db/src/test/factories";
import { parseMonitorRow } from "@openstatus/services/monitor";
import { afterAll, afterEach, beforeAll, expect, test, vi } from "vitest";

import { edgeRouter } from "../edge";
import { createInnerTRPCContext } from "../trpc";
import { triggerChecker } from "./checker";

const originalFetch = globalThis.fetch;

let ownWorkspaceId: number;
let ownUserId: number;
let otherWorkspaceId: number;

function caller() {
  return edgeRouter.createCaller(
    createInnerTRPCContext({
      req: undefined,
      session: { user: { id: String(ownUserId) } },
      // @ts-expect-error - minimal user for test
      user: { id: ownUserId },
      // @ts-expect-error - minimal workspace for test
      workspace: { id: ownWorkspaceId, limits: allPlans.team.limits },
    }),
  );
}

/** Stub the checker with a 200 and record each request body it is sent. */
function recordChecker() {
  const sent: Record<string, unknown>[] = [];
  globalThis.fetch = ((_url: string | URL | Request, init?: RequestInit) => {
    sent.push(JSON.parse(String(init?.body ?? "{}")));
    return Promise.resolve(
      new Response(
        JSON.stringify({
          status: 200,
          latency: 5,
          headers: {},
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
          region: "ams",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );
  }) as typeof globalThis.fetch;
  return sent;
}

beforeAll(async () => {
  const own = await createTestWorkspace();
  const other = await createTestWorkspace();
  ownWorkspaceId = own.workspace.id;
  ownUserId = own.user.id;
  otherWorkspaceId = other.workspace.id;
  await db.insert(environmentVariable).values([
    { workspaceId: ownWorkspaceId, key: "HOST", value: "api.example.com" },
    { workspaceId: ownWorkspaceId, key: "TOKEN", value: "t0ken" },
    { workspaceId: ownWorkspaceId, key: "PRIVATE", value: "10.0.0.1" },
    { workspaceId: otherWorkspaceId, key: "HOST", value: "other.example.com" },
    { workspaceId: otherWorkspaceId, key: "ONLY_OTHER", value: "leak" },
  ]);
});

afterEach(() => {
  globalThis.fetch = originalFetch;
  vi.unstubAllEnvs();
});

afterAll(async () => {
  await db.delete(monitor).where(eq(monitor.workspaceId, ownWorkspaceId));
  for (const id of [ownWorkspaceId, otherWorkspaceId]) {
    await db
      .delete(environmentVariable)
      .where(eq(environmentVariable.workspaceId, id));
  }
});

test("testHttp probes with the workspace's own values", async () => {
  const sent = recordChecker();
  await caller().checker.testHttp({
    url: "https://{{HOST}}/health",
    headers: [{ key: "Authorization", value: "Bearer {{TOKEN}}" }],
  });
  expect(sent[0]).toMatchObject({
    url: "https://api.example.com/health",
    headers: { Authorization: "Bearer t0ken" },
  });

  await expect(
    caller().checker.testHttp({ url: "https://{{ONLY_OTHER}}/" }),
  ).rejects.toMatchObject({
    code: "BAD_REQUEST",
    message: "Unknown environment variable: ONLY_OTHER",
  });
  expect(sent).toHaveLength(1);
});

test("testHttp still refuses a bad url and a resolved private one", async () => {
  const sent = recordChecker();
  for (const url of [
    "{{ not a url",
    "http://127.0.0.1/",
    "http://{{PRIVATE}}/",
  ]) {
    await expect(caller().checker.testHttp({ url })).rejects.toMatchObject({
      code: "BAD_REQUEST",
    });
  }
  expect(sent).toHaveLength(0);
});

test("the pre-save test probes resolved and the monitor is stored as written", async () => {
  const sent = recordChecker();
  const created = await caller().monitor.new({
    name: "checker-variables-presave",
    jobType: "http",
    url: "https://{{HOST}}/health",
    method: "GET",
    headers: [{ key: "Authorization", value: "Bearer {{TOKEN}}" }],
    assertions: [],
  });
  expect(sent[0]).toMatchObject({
    url: "https://api.example.com/health",
    headers: { Authorization: "Bearer t0ken" },
  });

  const [stored] = await db
    .select({ url: monitor.url, headers: monitor.headers })
    .from(monitor)
    .where(eq(monitor.id, created?.id ?? -1));
  expect(stored?.url).toBe("https://{{HOST}}/health");
  expect(stored?.headers).toContain("Bearer {{TOKEN}}");
});

test("a monitor whose url names an unknown key saves without the pre-save test", async () => {
  const sent = recordChecker();
  const created = await caller().monitor.new({
    name: "checker-variables-unknown-key",
    jobType: "http",
    url: "https://{{NOT_DEFINED}}/health",
    method: "GET",
    headers: [],
    assertions: [],
  });
  expect(sent).toHaveLength(0);

  const [stored] = await db
    .select({ url: monitor.url })
    .from(monitor)
    .where(eq(monitor.id, created?.id ?? -1));
  expect(stored?.url).toBe("https://{{NOT_DEFINED}}/health");
});

test("trigger sends a url whose value points at a private address as written", async () => {
  const inserted = await db
    .insert(monitor)
    .values({
      workspaceId: ownWorkspaceId,
      name: "checker-variables-trigger-private",
      jobType: "http",
      url: "http://{{PRIVATE}}/admin",
      headers: JSON.stringify([{ key: "Authorization", value: "{{TOKEN}}" }]),
      periodicity: "10m",
      regions: "ams",
      active: true,
    })
    .returning()
    .get();
  const input = parseMonitorRow(inserted);
  if (!input) throw new Error("monitor row did not parse");
  const sent = recordChecker();
  // it only dispatches in production; the procedure's production tracking needs a Next request scope
  vi.stubEnv("NODE_ENV", "production");

  await triggerChecker(input);

  expect(sent).toHaveLength(1);
  expect(sent[0]).toMatchObject({
    url: "http://{{PRIVATE}}/admin",
    headers: [{ key: "Authorization", value: "t0ken" }],
  });
});
