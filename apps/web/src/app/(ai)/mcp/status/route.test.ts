import { beforeEach, describe, expect, test, vi } from "vitest";

type GridItem = {
  slug: string;
  name: string;
  url: string;
  aliases: string[];
  indicator: string;
  status: string;
  statusMessage: string;
  escalated: boolean;
  reporters: number;
};

function service(overrides: Partial<GridItem> & { slug: string }): GridItem {
  return {
    name: overrides.slug,
    url: `https://${overrides.slug}.example`,
    aliases: [],
    indicator: "none",
    status: "operational",
    statusMessage: "All Systems Operational",
    escalated: false,
    reporters: 0,
    ...overrides,
  };
}

const state = vi.hoisted(() => ({
  grid: [] as unknown[],
  limited: false,
  detail: vi.fn(),
  component: vi.fn(),
  tracked: [] as Record<string, unknown>[],
}));

vi.mock("next/server", () => ({
  after: (task: () => Promise<void>) => void task(),
}));

vi.mock("@openstatus/analytics", () => ({
  Events: { McpRequest: { name: "mcp_request", channel: "mcp" } },
  setupAnalytics: async () => ({
    track: async (event: Record<string, unknown>) => {
      state.tracked.push(event);
    },
  }),
}));

vi.mock("@/lib/trpc/server", () => ({
  getQueryClient: () => ({
    fetchQuery: (options: { queryFn: () => Promise<unknown> }) =>
      options.queryFn(),
  }),
  trpc: {
    externalService: {
      grid: { queryOptions: () => ({ queryFn: async () => state.grid }) },
    },
  },
}));

vi.mock("@/content/status-markdown", () => ({
  loadStatusDetail: state.detail,
  loadStatusComponent: state.component,
  renderStatusDetailBody: (detail: { args: { name: string; slug: string } }) =>
    `# Is ${detail.args.name} down?\n\nSee [IDE](/status/${detail.args.slug}/ide.md) and /status.md\n\n`,
}));

vi.mock("@/lib/ratelimit", async () => {
  const config = await vi.importActual<typeof import("@/lib/ratelimit-config")>(
    "@/lib/ratelimit-config",
  );
  return {
    ...config,
    getClientIP: () => "203.0.113.7",
    ratelimitTiers: async (_id: string, tiers: { limit: number }[]) => ({
      success: !state.limited,
      limit: tiers[0].limit,
      remaining: 0,
      reset: Date.now() + 30_000,
      tier: tiers[0],
    }),
  };
});

const { DELETE, GET, POST } = await import("./route");

const URL_ = "https://www.openstatus.dev/mcp/status";

function rpc(method: string, params?: unknown, id: number | undefined = 1) {
  return POST(
    new Request(URL_, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
      },
      body: JSON.stringify({ jsonrpc: "2.0", id, method, params }),
    }),
  );
}

async function callTool(name: string, args: Record<string, unknown> = {}) {
  const res = await rpc("tools/call", { name, arguments: args });
  expect(res.status).toBe(200);
  const body = await res.json();
  return body.result as {
    content: { type: string; text: string }[];
    structuredContent?: {
      found?: boolean;
      total?: number;
      services?: { slug: string }[];
      service?: { slug: string; status: string };
      component?: Record<string, unknown>;
      candidates?: { slug: string }[];
    };
    isError?: boolean;
  };
}

const NOW = Date.UTC(2026, 11, 11, 12);

const UNAVAILABLE =
  "Status data is temporarily unavailable. Try again shortly.";

// Any use of the catalog throws, as a failed read would.
function failingGrid(): unknown[] {
  return new Proxy([], {
    get: () => {
      throw new Error("SQLITE_BUSY: secret-host:8080");
    },
  });
}

function serviceDetail(slug: string, name: string) {
  return {
    reports: null,
    args: {
      name,
      slug,
      url: `https://${slug}.example`,
      statusPageUrl: `https://status.${slug}.example`,
      description: null,
      effective: {
        indicator: "major",
        status: "partial_outage",
        escalated: true,
      },
      checkedAt: NOW,
      stale: false,
      providerMessage: "Elevated errors",
      reporters: 9,
      windowMinutes: 15,
      activeIncidents: [
        {
          name: "Elevated errors",
          status: "investigating",
          impact: "major",
          url: "https://stspg.io/abc",
          startedAt: new Date(NOW - 3_600_000),
          createdAt: new Date(NOW - 3_500_000),
          resolvedAt: null,
        },
      ],
      recentIncidents: [],
      components: [
        {
          slug: "ide",
          name: "IDE",
          groupName: null,
          indicator: "major",
          status: "partial_outage",
        },
        {
          slug: "web",
          name: "Web",
          groupName: "Apps",
          indicator: "none",
          status: "operational",
        },
      ],
      history: [],
      historyDays: 45,
    },
  };
}

function componentDetail(serviceSlug: string, slug: string) {
  return {
    args: {
      serviceName: "Cursor",
      serviceSlug,
      statusPageUrl: "https://status.cursor.example",
      fullName: "Cursor IDE",
      component: {
        slug,
        name: "IDE",
        groupName: null,
        description: null,
        indicator: "none",
        status: "operational",
      },
      escalated: false,
      checkedAt: NOW,
      stale: false,
      reporters: 0,
      windowMinutes: 15,
      incidents: [],
      history: [],
      historyDays: 45,
    },
  };
}

beforeEach(() => {
  state.limited = false;
  state.tracked = [];
  state.detail.mockReset();
  state.component.mockReset();
  state.grid = [
    service({ slug: "cursor", name: "Cursor" }),
    service({
      slug: "epic-games",
      name: "Epic Games",
      aliases: ["epicgames"],
      indicator: "critical",
      status: "major_outage",
      statusMessage: "Login is down",
    }),
    service({ slug: "epic-systems", name: "Epic Systems" }),
    service({
      slug: "intercom",
      name: "Intercom",
      indicator: "minor",
      status: "degraded_performance",
    }),
    service({
      slug: "mangadex",
      name: "MangaDex",
      escalated: true,
      reporters: 12,
    }),
  ];
});

describe("/mcp/status transport", () => {
  test("answers initialize without a credential or a session", async () => {
    const res = await rpc("initialize", {
      protocolVersion: "2025-06-18",
      capabilities: {},
      clientInfo: { name: "test", version: "0" },
    });
    expect(res.status).toBe(200);
    expect(res.headers.get("mcp-session-id")).toBeNull();
    expect(res.headers.get("www-authenticate")).toBeNull();
    const body = await res.json();
    expect(body.result.serverInfo.name).toBe("openstatus-status");
    expect(body.result.instructions).toContain("No account needed");
  });

  test("lists only the read-only directory tools", async () => {
    const res = await rpc("tools/list");
    const { result } = await res.json();
    expect(result.tools.map((t: { name: string }) => t.name).sort()).toEqual([
      "get_status",
      "list_current_outages",
      "search_services",
    ]);
    for (const tool of result.tools) {
      expect(tool.annotations.readOnlyHint).toBe(true);
    }
  });

  test("rejects a body that is not JSON with a parse error", async () => {
    const res = await POST(
      new Request(URL_, { method: "POST", body: "{nope" }),
    );
    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe(-32700);
  });

  test("answers 429 with Retry-After and the request id when limited", async () => {
    state.limited = true;
    const res = await rpc("tools/list", undefined, 42);
    expect(res.status).toBe(429);
    expect(Number(res.headers.get("retry-after"))).toBeGreaterThan(0);
    const body = await res.json();
    expect(body.id).toBe(42);
    expect(body.error.message).toContain("rate limit");
  });

  test("rejects a batch, which would pass the limit as one request", async () => {
    const res = await POST(
      new Request(URL_, {
        method: "POST",
        body: JSON.stringify([
          { jsonrpc: "2.0", id: 1, method: "tools/list" },
          { jsonrpc: "2.0", id: 2, method: "tools/list" },
        ]),
      }),
    );
    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe(-32600);
  });

  test("tracks the assistant, the tool and the server", async () => {
    await POST(
      new Request(URL_, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          accept: "application/json, text/event-stream",
          "user-agent": "openai-mcp/1.0.0",
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "initialize",
          params: {
            protocolVersion: "2025-06-18",
            capabilities: {},
            clientInfo: { name: "ChatGPT", version: "1.2" },
          },
        }),
      }),
    );
    await callTool("list_current_outages");
    await vi.waitFor(() => expect(state.tracked).toHaveLength(2));
    expect(state.tracked[0]).toMatchObject({
      name: "mcp_request",
      method: "initialize",
      client: "ChatGPT",
      clientVersion: "1.2",
      clientUserAgent: "openai-mcp/1.0.0",
      authenticated: false,
      server: "status",
    });
    expect(state.tracked[1]).toMatchObject({
      method: "tools/call",
      tool: "list_current_outages",
    });
  });

  test("has no stream to listen on and no session to end", async () => {
    const get = GET(
      new Request(URL_, { headers: { accept: "text/event-stream" } }),
    );
    expect(get.status).toBe(405);
    expect(get.headers.get("allow")).toBe("POST");
    expect(DELETE().status).toBe(405);
  });

  test("sends a browser to the docs", () => {
    const res = GET(new Request(URL_, { headers: { accept: "text/html" } }));
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe(
      "https://www.openstatus.dev/docs/reference/mcp-server#public-status-server",
    );
  });
});

describe("get_status", () => {
  test("answers a slug without reading the catalog", async () => {
    state.detail.mockResolvedValue(serviceDetail("cursor", "Cursor"));
    state.grid = failingGrid();
    const result = await callTool("get_status", { service: " Cursor " });
    expect(state.detail).toHaveBeenCalledWith("cursor");
    expect(result.isError).toBeFalsy();
    expect(result.structuredContent?.found).toBe(true);
  });

  test("returns the page as text with absolute, tagged links", async () => {
    state.detail.mockResolvedValue(serviceDetail("cursor", "Cursor"));
    const { text } = (await callTool("get_status", { service: "cursor" }))
      .content[0];
    expect(text).toContain("# Is Cursor down?");
    expect(text).toContain(
      "[IDE](https://www.openstatus.dev/status/cursor/ide.md)",
    );
    expect(text).toContain("and https://www.openstatus.dev/status.md");
    expect(text).toContain(
      "- openstatus page: https://www.openstatus.dev/status/cursor?ref=mcp-status",
    );
    expect(text).not.toMatch(/[\s(]\/status/);
  });

  test("returns the same answer as structured content", async () => {
    state.detail.mockResolvedValue(serviceDetail("cursor", "Cursor"));
    const { structuredContent } = await callTool("get_status", {
      service: "cursor",
    });
    expect(structuredContent).toEqual({
      found: true,
      service: {
        slug: "cursor",
        name: "Cursor",
        status: "partial_outage",
        answer: expect.stringContaining("Cursor"),
        userReportsEscalated: true,
        reporters: 9,
        message: "Elevated errors",
        checkedAt: new Date(NOW).toISOString(),
        url: "https://www.openstatus.dev/status/cursor?ref=mcp-status",
        officialStatusPage: "https://status.cursor.example",
        activeIncidents: [
          {
            name: "Elevated errors",
            status: "investigating",
            impact: "major",
            url: "https://stspg.io/abc",
            startedAt: new Date(NOW - 3_600_000).toISOString(),
          },
        ],
        affectedComponents: [
          { slug: "ide", name: "IDE", group: null, status: "partial_outage" },
        ],
        componentCount: 2,
      },
    });
  });

  test("reports a stale reading as unknown", async () => {
    const detail = serviceDetail("cursor", "Cursor");
    detail.args.stale = true;
    state.detail.mockResolvedValue(detail);
    const { structuredContent } = await callTool("get_status", {
      service: "cursor",
    });
    expect(structuredContent?.service?.status).toBe("unknown");
  });

  test("follows an alias to the canonical slug", async () => {
    state.detail.mockImplementation(async (slug: string) =>
      slug === "epicgames"
        ? { moved: { slug: "epic-games", name: "Epic Games" } }
        : serviceDetail("epic-games", "Epic Games"),
    );
    const result = await callTool("get_status", { service: "epicgames" });
    expect(result.structuredContent?.service?.slug).toBe("epic-games");
  });

  test("resolves a name that is not a slug through the catalog", async () => {
    state.detail.mockImplementation(async (slug: string) =>
      slug === "mangadex" ? serviceDetail("mangadex", "MangaDex") : null,
    );
    const result = await callTool("get_status", { service: "manga" });
    expect(state.detail).toHaveBeenLastCalledWith("mangadex");
    expect(result.structuredContent?.found).toBe(true);
  });

  test("returns the candidates when the name is ambiguous", async () => {
    state.detail.mockResolvedValue(null);
    const result = await callTool("get_status", { service: "epic" });
    const { text } = result.content[0];
    expect(text).toContain("matches 2 services");
    expect(result.structuredContent?.found).toBe(false);
    expect(result.structuredContent?.candidates?.map((c) => c.slug)).toEqual([
      "epic-games",
      "epic-systems",
    ]);
  });

  test("says so when nothing is tracked under that name", async () => {
    state.detail.mockResolvedValue(null);
    const result = await callTool("get_status", { service: "nope-corp" });
    expect(result.content[0].text).toContain("is tracked");
    expect(result.structuredContent).toEqual({ found: false, candidates: [] });
    expect(result.isError).toBeFalsy();
  });

  test("reads one component when asked", async () => {
    state.component.mockResolvedValue(componentDetail("cursor", "ide"));
    const result = await callTool("get_status", {
      service: "cursor",
      component: "IDE",
    });
    expect(state.component).toHaveBeenCalledWith("cursor", "ide");
    expect(result.content[0].text).toContain("# Is Cursor IDE down?");
    expect(result.content[0].text).toContain(
      "(https://www.openstatus.dev/status/cursor.md)",
    );
    expect(result.structuredContent?.component).toMatchObject({
      serviceSlug: "cursor",
      slug: "ide",
      status: "operational",
      url: "https://www.openstatus.dev/status/cursor/ide?ref=mcp-status",
    });
  });

  test("names the service when the component is unknown", async () => {
    state.component.mockResolvedValue(null);
    const result = await callTool("get_status", {
      service: "cursor",
      component: "nope",
    });
    expect(result.content[0].text).toContain('Cursor has no component "nope"');
    expect(result.structuredContent).toEqual({ found: false });
  });

  test("hides the cause when a read fails", async () => {
    state.detail.mockRejectedValue(new Error("SQLITE_BUSY: secret-host:8080"));
    const result = await callTool("get_status", { service: "cursor" });
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toBe(UNAVAILABLE);
  });

  test.each(["", "   "])("rejects a blank service name %j", async (service) => {
    const result = await callTool("get_status", { service });
    expect(result.isError).toBe(true);
    expect(state.detail).not.toHaveBeenCalled();
  });
});

describe("search_services", () => {
  test("returns matches with their status, capped by limit", async () => {
    const result = await callTool("search_services", {
      query: "epic",
      limit: 1,
    });
    expect(result.structuredContent?.total).toBe(2);
    expect(result.structuredContent?.services).toEqual([
      {
        slug: "epic-games",
        name: "Epic Games",
        status: "major_outage",
        userReportsEscalated: false,
        reporters: 0,
        message: "Login is down",
        url: "https://www.openstatus.dev/status/epic-games?ref=mcp-status",
      },
    ]);
    expect(result.content[0].text).toContain("showing 1");
  });

  test("rejects a blank query instead of matching every service", async () => {
    const result = await callTool("search_services", { query: "   " });
    expect(result.isError).toBe(true);
    expect(result.structuredContent).toBeUndefined();
  });

  test("hides the cause when the catalog read fails", async () => {
    state.grid = failingGrid();
    const result = await callTool("search_services", { query: "epic" });
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toBe(UNAVAILABLE);
  });

  test("reports no match as an empty list, not an error", async () => {
    const result = await callTool("search_services", { query: "zzz" });
    expect(result.structuredContent).toEqual({ total: 0, services: [] });
    expect(result.isError).toBeFalsy();
  });
});

describe("list_current_outages", () => {
  test("lists provider issues and user-report spikes, worst first", async () => {
    const result = await callTool("list_current_outages");
    expect(result.structuredContent?.services?.map((s) => s.slug)).toEqual([
      "epic-games",
      "intercom",
      "mangadex",
    ]);
    expect(result.content[0].text).toContain("12 user reports");
  });

  test("hides the cause when the catalog read fails", async () => {
    state.grid = failingGrid();
    const result = await callTool("list_current_outages");
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toBe(UNAVAILABLE);
  });

  test("says so when nothing is wrong", async () => {
    state.grid = [service({ slug: "cursor", name: "Cursor" })];
    const result = await callTool("list_current_outages");
    expect(result.structuredContent).toEqual({ total: 0, services: [] });
    expect(result.content[0].text).toContain("No tracked service");
  });
});
