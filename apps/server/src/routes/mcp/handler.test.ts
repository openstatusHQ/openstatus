import { sentry } from "@hono/sentry";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { Events } from "@openstatus/analytics";
import { db, desc, eq, inArray } from "@openstatus/db";
import type { Scope, Workspace } from "@openstatus/db/src/schema";
import { auditLog, draft, page, statusReport } from "@openstatus/db/src/schema";
import { ForbiddenError } from "@openstatus/services";
import { createStatusReportTool } from "@openstatus/services/agent-tools";
import { resourceMetadataUrl } from "@openstatus/services/oauth";
import { SEEDED_WORKSPACE_TEAM_ID } from "@openstatus/services/test/fixtures";
import { Hono } from "hono";
import { requestId } from "hono/request-id";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  test,
  type Mock,
} from "vitest";

import { handleError } from "../../libs/errors";
import { oauthConfigFromEnv } from "../oauth/config";
import { toServiceCtx } from "./adapter";
import { mcpRoute } from "./index";
import { createMcpServer } from "./server";

/**
 * Build a fresh Hono app with the same middleware chain as production.
 * `@hono/sentry` is mounted even without a DSN — `handleError` reads
 * `c.get("sentry")` on client errors (status < 499) and would silently
 * fail without it, masking 401s as 200s.
 */
function makeApp() {
  const app = new Hono<{ Variables: { event: Record<string, unknown> } }>();
  app.use("*", sentry({ dsn: undefined }));
  app.use("*", requestId());
  app.use("*", async (c, next) => {
    // The auth middleware consults `c.get("event")` to record auth_method.
    c.set("event", {});
    await next();
  });
  app.onError(handleError);
  app.route("/mcp", mcpRoute);
  return app;
}

const KEY = String(SEEDED_WORKSPACE_TEAM_ID);

/**
 * Build a JSON-RPC POST request. Pass `key: false` to omit the
 * `x-openstatus-key` header entirely (testing the unauthenticated
 * path) — `undefined` would trigger the parameter default and
 * silently authenticate, masking the missing-auth case.
 */
function jsonRpc(body: object, key: string | false = KEY, query = ""): Request {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Accept: "application/json, text/event-stream",
  };
  if (key !== false) headers["x-openstatus-key"] = key;
  return new Request(`http://localhost/mcp${query}`, {
    method: "POST",
    headers,
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, ...body }),
  });
}

async function readJsonRpc(
  res: Response,
): Promise<{ result?: unknown; error?: { code: number; message: string } }> {
  const ct = res.headers.get("content-type") ?? "";
  if (ct.includes("text/event-stream")) {
    const text = await res.text();
    // SSE frames look like `event: message\ndata: {...}\n\n`. Pull the
    // first `data:` payload.
    const match = text.match(/data:\s*({.*})/);
    if (!match) throw new Error(`no data frame in SSE response: ${text}`);
    return JSON.parse(match[1]);
  }
  return res.json() as Promise<{
    result?: unknown;
    error?: { code: number; message: string };
  }>;
}

describe("MCP transport", () => {
  test("a request without a key is a 401 that starts OAuth discovery", async () => {
    const app = makeApp();
    const res = await app.fetch(jsonRpc({ method: "initialize" }, false));
    expect(res.status).toBe(401);
    // RFC 9728: the challenge points at the protected-resource metadata, which
    // is how an MCP client finds the authorization server. Without it the
    // client has a dead endpoint rather than a protected one.
    const challenge = res.headers.get("WWW-Authenticate") ?? "";
    expect(challenge.startsWith("Bearer ")).toBe(true);
    expect(challenge).toContain(
      `resource_metadata="${resourceMetadataUrl(oauthConfigFromEnv().issuer)}"`,
    );
  });

  test("a present but empty key is a 401 too", async () => {
    const app = makeApp();
    const res = await app.fetch(jsonRpc({ method: "resources/list" }, ""));
    expect(res.status).toBe(401);
    expect(res.headers.get("WWW-Authenticate")).toBeTruthy();
  });

  test("serves Glama verification JSON without auth or redirect", async () => {
    const app = makeApp();
    const res = await app.request("/mcp/.well-known/glama.json");
    expect(res.status).toBe(200);
    expect(res.headers.get("location")).toBeNull();
    expect(res.headers.get("content-type")).toContain("application/json");
    expect(await res.json()).toEqual({
      $schema: "https://glama.ai/mcp/schemas/connector.json",
      claim: "glama_claim_PuppitvYWyjwwq56qv5Yt9xmP92aiyL1",
    });
  });

  test("resources/list serves the public documents to an authenticated key", async () => {
    const app = makeApp();
    const res = await app.fetch(jsonRpc({ method: "resources/list" }));
    expect(res.status).toBe(200);
    const body = await readJsonRpc(res);
    const resources = (body.result as { resources: { uri: string }[] })
      .resources;
    expect(resources.map((r) => r.uri).sort()).toEqual([
      "https://api.openstatus.dev/openapi.json",
      "https://www.openstatus.dev/docs/reference/mcp-server",
      "https://www.openstatus.dev/llms.txt",
    ]);
  });

  // Flip to an explicit experimental list once the first gated tool lands.
  test.each(["tools/list", "resources/list"])(
    "%s is the same with ?experimental=1 while nothing is gated",
    async (method) => {
      const app = makeApp();
      const [stable, experimental] = await Promise.all(
        [jsonRpc({ method }), jsonRpc({ method }, KEY, "?experimental=1")].map(
          async (req) => {
            const res = await app.fetch(req);
            expect(res.status).toBe(200);
            return (await readJsonRpc(res)).result;
          },
        ),
      );
      expect(stable).toBeDefined();
      expect(experimental).toEqual(stable);
    },
  );

  test("tools/list returns the expected registered tool set", async () => {
    const app = makeApp();
    const res = await app.fetch(jsonRpc({ method: "tools/list" }));
    expect(res.status).toBe(200);
    const body = await readJsonRpc(res);
    const tools = (body.result as { tools: { name: string }[] }).tools;
    const names = tools.map((t) => t.name).sort();
    expect(names).toEqual([
      "add_incident_note",
      "add_maintenance_update",
      "add_page_component",
      "add_status_report_update",
      "approve_postmortem",
      "create_component_group",
      "create_environment_variable",
      "create_maintenance",
      "create_monitor",
      "create_playbook",
      "create_status_page",
      "create_status_report",
      "create_webhook_endpoint",
      "declare_incident",
      "delete_maintenance_update",
      "delete_status_report_update",
      "delete_webhook_endpoint",
      "discard_draft",
      "draft_postmortem",
      "get_audit_log",
      "get_content_page",
      "get_doc_page",
      "get_draft",
      "get_event",
      "get_incident",
      "get_maintenance",
      "get_monitor",
      "get_monitor_status",
      "get_monitor_summary",
      "get_playbook",
      "get_postmortem",
      "get_response_log",
      "get_status_report",
      "get_workspace",
      "list_audit_logs",
      "list_drafts",
      "list_environment_variables",
      "list_event_types",
      "list_events",
      "list_incidents",
      "list_maintenances",
      "list_monitors",
      "list_notifications",
      "list_page_components",
      "list_playbooks",
      "list_private_locations",
      "list_response_logs",
      "list_status_pages",
      "list_status_reports",
      "list_webhook_deliveries",
      "list_webhook_endpoints",
      "publish_draft",
      "replay_webhook_delivery",
      "resolve_incident",
      "resolve_status_report",
      "search_content",
      "search_docs",
      "send_webhook_test_event",
      "set_incident_status",
      "submit_feedback",
      "update_component_group",
      "update_draft",
      "update_environment_variable",
      "update_incident",
      "update_maintenance",
      "update_maintenance_update",
      "update_monitor",
      "update_page_component",
      "update_playbook",
      "update_status_page",
      "update_status_report",
      "update_status_report_update",
      "update_webhook_endpoint",
    ]);
  });

  test("tools/call list_status_pages succeeds with valid auth", async () => {
    const app = makeApp();
    const res = await app.fetch(
      jsonRpc({
        method: "tools/call",
        params: { name: "list_status_pages", arguments: {} },
      }),
    );
    expect(res.status).toBe(200);
    const body = await readJsonRpc(res);
    expect(body.error).toBeUndefined();
    const result = body.result as {
      structuredContent?: { items: unknown[] };
      isError?: boolean;
    };
    expect(result.isError).toBeUndefined();
    expect(Array.isArray(result.structuredContent?.items)).toBe(true);
  });

  test("tools/call with unknown tool name surfaces an error", async () => {
    const app = makeApp();
    const res = await app.fetch(
      jsonRpc({
        method: "tools/call",
        params: { name: "definitely_not_a_tool", arguments: {} },
      }),
    );
    // The SDK can surface unknown-tool failures three ways: as a
    // JSON-RPC error, an HTTP 4xx, or as a `tools/call` result with
    // `isError: true`. Accept any — assert "not silently successful".
    if (res.status === 200) {
      const body = (await readJsonRpc(res)) as {
        result?: { isError?: boolean };
        error?: { code: number; message: string };
      };
      const failed = body.error !== undefined || body.result?.isError === true;
      expect(failed).toBe(true);
    } else {
      expect(res.status).toBeGreaterThanOrEqual(400);
    }
  });

  test("update_status_report rejects status: 'resolved' via Zod refine", async () => {
    const app = makeApp();
    // We don't need a real status report — input validation runs
    // against the schema before the handler executes, so the SDK
    // surfaces the refine error regardless of statusReportId.
    const res = await app.fetch(
      jsonRpc({
        method: "tools/call",
        params: {
          name: "update_status_report",
          arguments: { statusReportId: 1, status: "resolved" },
        },
      }),
    );
    expect(res.status).toBe(200);
    const body = (await readJsonRpc(res)) as {
      result?: { isError?: boolean; content?: { text: string }[] };
      error?: { code: number; message: string };
    };
    const failed = body.error !== undefined || body.result?.isError === true;
    expect(failed).toBe(true);
    const text = body.error?.message ?? body.result?.content?.[0]?.text ?? "";
    expect(text).toMatch(/resolve_status_report/);
  });

  test("tools/list advertises non-empty descriptions and schemas", async () => {
    const app = makeApp();
    const res = await app.fetch(jsonRpc({ method: "tools/list" }));
    const body = await readJsonRpc(res);
    const tools = (
      body.result as {
        tools: {
          name: string;
          title?: string;
          description?: string;
          inputSchema?: object;
          outputSchema?: object;
          annotations?: {
            title?: string;
            readOnlyHint?: boolean;
            destructiveHint?: boolean;
          };
        }[];
      }
    ).tools;
    expect(tools.length).toBeGreaterThan(0);
    for (const tool of tools) {
      expect(tool.description?.length ?? 0).toBeGreaterThan(40);
      expect(tool.inputSchema).toBeDefined();
      expect(tool.outputSchema).toBeDefined();
      // Claude Connectors Directory requirement: every tool carries a
      // title and a readOnlyHint or destructiveHint.
      expect(tool.title?.length ?? 0, tool.name).toBeGreaterThan(0);
      expect(tool.annotations?.title, tool.name).toBe(tool.title);
      expect(
        tool.annotations?.readOnlyHint !== undefined ||
          tool.annotations?.destructiveHint !== undefined,
        tool.name,
      ).toBe(true);
    }
  });
});

/**
 * `@openstatus/analytics` is swapped for a double (test.importmap.json) whose
 * spies live on `globalThis.__analyticsSpies`.
 */
const analyticsSpies = (globalThis as Record<string, unknown>)
  .__analyticsSpies as { track: Mock; setupAnalytics: Mock };

/**
 * Tracking is fire-and-forget — `track` runs in a microtask chained off
 * `setupAnalytics`, which may not have settled when `app.fetch` resolves.
 */
async function flushTracking() {
  await new Promise((resolve) => setTimeout(resolve, 0));
}

describe("MCP transport — analytics", () => {
  beforeEach(() => {
    analyticsSpies.setupAnalytics.mockClear();
    analyticsSpies.track.mockClear();
  });

  test("tools/call tracks mcp_request with the tool name", async () => {
    const app = makeApp();
    await app.fetch(
      jsonRpc({
        method: "tools/call",
        params: { name: "list_status_pages", arguments: {} },
      }),
    );
    await flushTracking();

    const identify = analyticsSpies.setupAnalytics.mock.calls[0]?.[0] as Record<
      string,
      unknown
    >;
    expect(identify?.userId).toBe(`api_${SEEDED_WORKSPACE_TEAM_ID}`);
    expect(identify?.workspaceId).toBe(`${SEEDED_WORKSPACE_TEAM_ID}`);
    expect(identify?.source).toBe("mcp");

    const event = analyticsSpies.track.mock.calls[0]?.[0] as Record<
      string,
      unknown
    >;
    expect(event?.name).toBe(Events.McpRequest.name);
    expect(event?.method).toBe("tools/call");
    expect(event?.tool).toBe("list_status_pages");
    expect(event?.authenticated).toBe(true);
  });

  test("a rejected request is not tracked", async () => {
    const app = makeApp();
    await app.fetch(jsonRpc({ method: "resources/list" }, false));
    await flushTracking();

    // `authMiddleware` throws before the handler runs, so unauthenticated
    // traffic never reaches the tracker: the event counts real MCP calls.
    expect(analyticsSpies.track.mock.calls.length).toBe(0);
  });
});

/**
 * End-to-end actor stamping — drive a real `tools/call` through
 * `app.fetch` and verify the resulting audit row has
 * `actorType: "mcp"` and a real `actorId` (the API key id captured by
 * the auth middleware, not a workspace placeholder). Distinct from the
 * unit tests, which assert this on direct handler calls — this proves
 * the entire chain (auth → toServiceCtx → tool → service → emitAudit)
 * end-to-end.
 *
 * Cannot use `withTestTransaction` here because the request goes
 * through `app.fetch` which reaches the default db. Tracks created ids
 * for `afterAll` cleanup.
 */
describe("MCP transport — audit stamping", () => {
  const E2E_PREFIX = "mcp-handler-test";
  const E2E_SLUG_SUFFIX = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  let e2ePageId: number | null = null;
  const createdReports: number[] = [];

  beforeAll(async () => {
    const row = await db
      .insert(page)
      .values({
        workspaceId: SEEDED_WORKSPACE_TEAM_ID,
        title: `${E2E_PREFIX}-page`,
        description: "e2e page",
        slug: `${E2E_PREFIX}-page-slug-${E2E_SLUG_SUFFIX}`,
        customDomain: "",
      })
      .returning()
      .get();
    e2ePageId = row.id;
  });

  afterAll(async () => {
    for (const id of createdReports) {
      await db
        .delete(auditLog)
        .where(eq(auditLog.entityId, String(id)))
        .catch(() => undefined);
      await db
        .delete(statusReport)
        .where(eq(statusReport.id, id))
        .catch(() => undefined);
    }
    if (e2ePageId !== null) {
      await db
        .delete(page)
        .where(eq(page.id, e2ePageId))
        .catch(() => undefined);
    }
  });

  test("tools/call create_status_report writes audit row with transport=mcp", async () => {
    const app = makeApp();
    if (e2ePageId === null) throw new Error("setup failed");
    const res = await app.fetch(
      jsonRpc({
        method: "tools/call",
        params: {
          name: "create_status_report",
          arguments: {
            title: `${E2E_PREFIX}-create`,
            status: "investigating",
            message: "e2e investigating",
            pageId: e2ePageId,
            pageComponentIds: [],
            notify: false,
          },
        },
      }),
    );
    expect(res.status).toBe(200);
    const body = await readJsonRpc(res);
    expect(body.error).toBeUndefined();
    const result = body.result as {
      isError?: boolean;
      structuredContent?: {
        statusReport: { id: number };
      };
    };
    expect(result.isError).toBeUndefined();
    const reportId = result.structuredContent?.statusReport.id;
    expect(reportId).toBeGreaterThan(0);
    if (typeof reportId === "number") createdReports.push(reportId);

    const rows = await db
      .select()
      .from(auditLog)
      .where(eq(auditLog.entityId, String(reportId)))
      .orderBy(desc(auditLog.id))
      .all();
    const createRow = rows.find((r) => r.action === "status_report.create");
    expect(createRow).toBeDefined();
    expect(createRow?.actorType).toBe("mcp");
    // In dev mode `validateKey` short-circuits the custom-key DB
    // lookup and treats the input string as both ownerId and keyId.
    // Asserting actorId === KEY proves keyId propagates structurally
    // through auth → adapter → service → audit, but does NOT exercise
    // the production `api_key.id` path. A NODE_ENV=production test
    // with a real api_key fixture would close that gap; out of scope
    // here because flipping NODE_ENV reroutes other middleware.
    expect(createRow?.actorId).toBe(KEY);
    // No `createdById` available in dev mode → audit's actorUserId
    // is null. Production custom keys would carry the creator's id.
    expect(createRow?.actorUserId).toBeNull();
  });
});

/**
 * The HTTP route resolves dev keys to `'*'`, so scoped credentials are
 * exercised against the server the route builds, over an in-memory
 * transport. `isAgentToolAvailable` only reads `workspace.id`.
 */
const scopedWorkspace = {
  id: SEEDED_WORKSPACE_TEAM_ID,
  slug: "ws",
  name: "ws",
  // `audit-log` on so the audit tools register (scope `read`).
  limits: { "audit-log": true },
} as unknown as Workspace;

function scopedCtx(scopes: Scope[]) {
  return toServiceCtx({
    workspace: scopedWorkspace,
    apiKey: { id: "scoped-key", scopes },
    requestId: "req-scoped",
  });
}

async function connectScoped(scopes: Scope[]) {
  const server = createMcpServer(scopedCtx(scopes));
  const client = new Client({ name: "probe", version: "test" });
  const [clientTransport, serverTransport] =
    InMemoryTransport.createLinkedPair();
  await Promise.all([
    server.connect(serverTransport),
    client.connect(clientTransport),
  ]);
  return { client, close: () => client.close() };
}

const INCIDENT_GROUP_TOOLS = [
  "add_incident_note",
  "add_maintenance_update",
  "add_status_report_update",
  "approve_postmortem",
  "create_maintenance",
  "create_playbook",
  "create_status_report",
  "declare_incident",
  "delete_maintenance_update",
  "delete_status_report_update",
  "discard_draft",
  "draft_postmortem",
  "get_draft",
  "get_event",
  "get_incident",
  "get_maintenance",
  "get_playbook",
  "get_postmortem",
  "get_status_report",
  "list_drafts",
  "list_events",
  "list_incidents",
  "list_maintenances",
  "list_playbooks",
  "list_status_reports",
  "publish_draft",
  "resolve_incident",
  "resolve_status_report",
  "set_incident_status",
  "update_draft",
  "update_incident",
  "update_maintenance",
  "update_maintenance_update",
  "update_playbook",
  "update_status_report",
  "update_status_report_update",
];

const ANY_TOOLS = [
  "get_content_page",
  "get_doc_page",
  "get_workspace",
  "list_event_types",
  "search_content",
  "search_docs",
  "submit_feedback",
];

// Snapshots span every group, so only the `read` umbrella (or above) sees them.
const AUDIT_TOOLS = ["get_audit_log", "list_audit_logs"];

const OTHER_GROUP_TOOLS = [
  "create_environment_variable",
  "list_environment_variables",
  "update_environment_variable",
  "get_monitor",
  "get_monitor_status",
  "get_monitor_summary",
  "get_response_log",
  "list_monitors",
  "list_response_logs",
  "list_notifications",
  "list_page_components",
  "list_private_locations",
  "list_status_pages",
  "list_webhook_endpoints",
  "list_webhook_deliveries",
];

const WEBHOOK_READ_TOOLS = [
  "list_webhook_deliveries",
  "list_webhook_endpoints",
];

const WEBHOOK_WRITE_TOOLS = [
  "create_webhook_endpoint",
  "delete_webhook_endpoint",
  "replay_webhook_delivery",
  "send_webhook_test_event",
  "update_webhook_endpoint",
];

describe("MCP transport — group scopes", () => {
  test("sends write-confirmation instructions on initialize", async () => {
    const { client, close } = await connectScoped(["incidents:write"]);
    try {
      const instructions = client.getInstructions();
      expect(instructions).toContain("Confirm every write before calling it");
      expect(instructions).toContain("resolve_status_report");
    } finally {
      await close();
    }
  });

  test("incidents:write lists the incident group plus `any` tools and nothing else", async () => {
    const { client, close } = await connectScoped(["incidents:write"]);
    try {
      const { tools } = await client.listTools();
      const names = tools.map((t) => t.name).sort();
      expect(names).toEqual([...INCIDENT_GROUP_TOOLS, ...ANY_TOOLS].sort());
      for (const name of OTHER_GROUP_TOOLS) expect(names).not.toContain(name);
    } finally {
      await close();
    }
  });

  test("incidents:draft lists what it can draft, and nothing that publishes or deletes", async () => {
    const { client, close } = await connectScoped(["incidents:draft"]);
    try {
      const names = (await client.listTools()).tools.map((t) => t.name);
      for (const name of [
        "create_status_report",
        "add_status_report_update",
        "resolve_status_report",
        "update_status_report",
        "create_maintenance",
        "add_maintenance_update",
        "update_maintenance",
        "list_drafts",
        "get_draft",
        "update_draft",
        "discard_draft",
        // a draft credential reads what it drafts on
        "list_status_reports",
        "get_status_report",
      ])
        expect(names, name).toContain(name);
      for (const name of [
        "publish_draft",
        "approve_postmortem",
        "update_status_report_update",
        "delete_status_report_update",
        "delete_maintenance_update",
        ...OTHER_GROUP_TOOLS,
      ])
        expect(names, name).not.toContain(name);
    } finally {
      await close();
    }
  });

  test("incidents:read sees no draft: a draft is unpublished text", async () => {
    const { client, close } = await connectScoped(["incidents:read"]);
    try {
      const names = (await client.listTools()).tools.map((t) => t.name);
      expect(names).toContain("list_status_reports");
      for (const name of ["list_drafts", "get_draft", "create_status_report"])
        expect(names, name).not.toContain(name);
    } finally {
      await close();
    }
  });

  test("monitors:read sees `any` tools and no write tool", async () => {
    const { client, close } = await connectScoped(["monitors:read"]);
    try {
      const { tools } = await client.listTools();
      const names = tools.map((t) => t.name);
      for (const name of ANY_TOOLS) expect(names).toContain(name);
      for (const name of ["list_monitors", "get_monitor", "get_monitor_status"])
        expect(names).toContain(name);
      expect(names).not.toContain("create_monitor");
      expect(names).toContain("list_environment_variables");
      expect(names).not.toContain("create_environment_variable");
      expect(names).not.toContain("update_environment_variable");
      for (const name of INCIDENT_GROUP_TOOLS)
        expect(names).not.toContain(name);
      for (const tool of tools) {
        // Writes a row for the openstatus team, nothing in the workspace.
        if (tool.name === "submit_feedback") {
          expect(tool.annotations?.readOnlyHint).toBeUndefined();
          continue;
        }
        expect(tool.annotations?.readOnlyHint, tool.name).toBe(true);
      }
    } finally {
      await close();
    }
  });

  test("notifications:read sees the webhook reads, notifications:write its writes", async () => {
    const reader = await connectScoped(["notifications:read"]);
    try {
      const names = (await reader.client.listTools()).tools.map((t) => t.name);
      for (const name of WEBHOOK_READ_TOOLS) expect(names).toContain(name);
      for (const name of WEBHOOK_WRITE_TOOLS) expect(names).not.toContain(name);
    } finally {
      await reader.close();
    }
    const writer = await connectScoped(["notifications:write"]);
    try {
      const { tools } = await writer.client.listTools();
      for (const name of WEBHOOK_WRITE_TOOLS) {
        const tool = tools.find((t) => t.name === name);
        expect(tool?.annotations?.readOnlyHint, name).toBe(false);
        expect(tool?.annotations?.destructiveHint, name).toBe(true);
      }
      // events are read with incidents:read, not the notifications group
      const names = tools.map((t) => t.name);
      expect(names).not.toContain("list_events");
      expect(names).not.toContain("get_event");
    } finally {
      await writer.close();
    }
  });

  test("audit tools need the read umbrella, not a group scope", async () => {
    for (const scopes of [
      ["incidents:write"],
      ["monitors:read"],
    ] as Scope[][]) {
      const { client, close } = await connectScoped(scopes);
      try {
        const names = (await client.listTools()).tools.map((t) => t.name);
        for (const name of AUDIT_TOOLS) expect(names).not.toContain(name);
      } finally {
        await close();
      }
    }
    const { client, close } = await connectScoped(["read"]);
    try {
      const names = (await client.listTools()).tools.map((t) => t.name);
      for (const name of AUDIT_TOOLS) expect(names).toContain(name);
    } finally {
      await close();
    }
  });

  test("monitors:read calling a write tool directly is refused at both layers", async () => {
    const { client, close } = await connectScoped(["monitors:read"]);
    try {
      // Transport layer: the tool was never registered for this key, so the
      // SDK answers with an error result naming the unknown tool.
      const result = await client.callTool({
        name: "create_status_report",
        arguments: {
          title: "x",
          status: "investigating",
          message: "x",
          pageId: 1,
          pageComponentIds: [],
          notify: false,
        },
      });
      expect(result.isError).toBe(true);
      expect(JSON.stringify(result.content)).toMatch(/create_status_report/);
    } finally {
      await close();
    }

    // Service layer: `requireScope` fires before any DB lookup.
    await expect(
      createStatusReportTool.run({
        ctx: scopedCtx(["monitors:read"]),
        input: {
          title: "x",
          status: "investigating",
          message: "x",
          pageId: 1,
          pageComponentIds: [],
          notify: false,
        },
      }),
    ).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe("MCP transport — drafts", () => {
  const PREFIX = "mcp-draft-test";
  let pageId: number;
  const draftIds: number[] = [];

  beforeAll(async () => {
    const row = await db
      .insert(page)
      .values({
        workspaceId: SEEDED_WORKSPACE_TEAM_ID,
        title: `${PREFIX}-page`,
        description: "draft page",
        slug: `${PREFIX}-${crypto.randomUUID().slice(0, 8)}`,
        customDomain: "",
      })
      .returning()
      .get();
    pageId = row.id;
  });

  afterAll(async () => {
    // by what only this suite wrote: its drafts, its title, its page
    if (draftIds.length > 0) {
      await db
        .delete(draft)
        .where(inArray(draft.id, draftIds))
        .catch(() => undefined);
    }
    await db
      .delete(statusReport)
      .where(eq(statusReport.title, `${PREFIX}-report`))
      .catch(() => undefined);
    await db
      .delete(page)
      .where(eq(page.id, pageId))
      .catch(() => undefined);
  });

  const reports = () =>
    db
      .select({ id: statusReport.id })
      .from(statusReport)
      .where(eq(statusReport.title, `${PREFIX}-report`))
      .all();

  test("a draft credential's write is stored, and a write credential publishes it", async () => {
    const drafter = await connectScoped(["incidents:draft"]);
    let draftId: number;
    try {
      const saved = await drafter.client.callTool({
        name: "create_status_report",
        arguments: {
          title: `${PREFIX}-report`,
          status: "investigating",
          message: "We are looking into it.",
          pageId,
          pageComponentIds: [],
          notify: true,
        },
      });
      expect(saved.isError).toBeFalsy();
      const content = saved.structuredContent as {
        state: string;
        draft?: { id: number; verb: string };
        statusReport?: unknown;
      };
      expect(content.state).toBe("draft");
      expect(content.statusReport).toBeUndefined();
      expect(content.draft?.verb).toBe("statusReport.create");
      if (!content.draft) throw new Error("expected a draft");
      draftId = content.draft.id;
      draftIds.push(draftId);
      // nothing public exists
      expect(await reports()).toEqual([]);

      const listed = await drafter.client.callTool({
        name: "list_drafts",
        arguments: {},
      });
      expect(JSON.stringify(listed.structuredContent)).toContain(
        `${PREFIX}-report`,
      );

      // not registered for this credential
      const refused = await drafter.client.callTool({
        name: "publish_draft",
        arguments: { draftId },
      });
      expect(refused.isError).toBe(true);
      expect(await reports()).toEqual([]);
    } finally {
      await drafter.close();
    }

    const publisher = await connectScoped(["incidents:write"]);
    try {
      const published = await publisher.client.callTool({
        name: "publish_draft",
        arguments: { draftId },
      });
      expect(published.isError, JSON.stringify(published.content)).toBeFalsy();
      expect(await reports()).toHaveLength(1);

      // a write credential's own call runs directly
      const direct = await publisher.client.callTool({
        name: "create_status_report",
        arguments: {
          title: `${PREFIX}-report`,
          status: "investigating",
          message: "Direct.",
          pageId,
          pageComponentIds: [],
          notify: false,
        },
      });
      expect(
        (direct.structuredContent as { state: string } | undefined)?.state,
      ).toBe("published");
      expect(await reports()).toHaveLength(2);
    } finally {
      await publisher.close();
    }
  });
});
