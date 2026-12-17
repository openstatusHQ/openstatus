import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

const state = vi.hoisted(() => ({
  gatePage: null as Record<string, unknown> | null,
  page: null as Record<string, unknown> | null,
  passwordAuthorized: false,
  sessionEmail: null as string | null,
  requestHeaders: new Headers(),
  getCalls: [] as unknown[],
}));

vi.mock("next/headers", () => ({
  headers: async () => state.requestHeaders,
  cookies: async () => ({ get: () => undefined }),
}));

vi.mock("@/lib/auth", () => ({
  auth: async () =>
    state.sessionEmail ? { user: { email: state.sessionEmail } } : null,
}));

vi.mock("@/lib/trpc/server", () => ({
  trpc: {
    statusPage: {
      getGate: { queryOptions: (input: unknown) => ({ kind: "gate", input }) },
      get: { queryOptions: (input: unknown) => ({ kind: "get", input }) },
      isPasswordAuthorized: {
        queryOptions: (input: unknown) => ({ kind: "password", input }),
      },
    },
  },
  getQueryClient: () => ({
    fetchQuery: async (options: { kind: string; input: unknown }) => {
      if (options.kind === "gate") return state.gatePage;
      if (options.kind === "get") {
        state.getCalls.push(options.input);
        return state.page;
      }
      return state.passwordAuthorized;
    },
  }),
}));

const { GET } = await import("./route");

function makeGate(overrides: Record<string, unknown> = {}) {
  return {
    slug: "acme",
    customDomain: "",
    accessType: "public",
    authEmailDomains: null,
    allowedIpRanges: null,
    homepageUrl: "https://acme.com",
    contactUrl: "mailto:ops@acme.com",
    defaultTimezone: "UTC",
    whiteLabel: false,
    ...overrides,
  };
}

function makePage(overrides: Record<string, unknown> = {}) {
  const updatedAt = new Date("2026-10-01T12:00:00.000Z");
  return {
    id: 1,
    title: "Acme Status",
    description: "All services",
    slug: "acme",
    customDomain: "",
    homepageUrl: "https://acme.com",
    contactUrl: "mailto:ops@acme.com",
    status: "success",
    accessType: "public",
    createdAt: updatedAt,
    updatedAt,
    monitors: [
      { id: 10, name: "API", description: "Core API", status: "success" },
    ],
    pageComponents: [
      {
        id: 20,
        name: "API",
        description: "Core API",
        monitorId: 10,
        order: 0,
        groupId: null,
        groupOrder: 0,
      },
    ],
    pageComponentGroups: [],
    maintenances: [
      {
        id: 30,
        title: "DB Upgrade",
        message: "Planned",
        from: new Date("2026-10-02T00:00:00.000Z"),
        to: new Date("2026-10-02T01:00:00.000Z"),
        createdAt: updatedAt,
        updatedAt,
        maintenanceUpdates: [
          {
            id: 31,
            message: "Starting soon",
            date: new Date("2026-10-02T00:00:00.000Z"),
            updatedAt,
          },
        ],
        maintenancesToPageComponents: [
          { pageComponentId: 20, pageComponent: { monitorId: 10 } },
        ],
      },
    ],
    statusReports: [
      {
        id: 40,
        title: "Elevated latency",
        status: "resolved",
        createdAt: updatedAt,
        updatedAt,
        statusReportUpdates: [
          {
            id: 41,
            status: "resolved",
            message: "Back to normal",
            date: updatedAt,
            updatedAt,
          },
        ],
        statusReportsToPageComponents: [
          { pageComponentId: 20, pageComponent: { monitorId: 10 } },
        ],
      },
    ],
    ...overrides,
  };
}

function call(
  path: string[],
  init: {
    host?: string;
    headers?: Record<string, string>;
    search?: string;
  } = {},
) {
  const host = init.host ?? "acme.openstatus.dev";
  const headers = new Headers({
    "x-forwarded-host": host,
    ...init.headers,
  });
  state.requestHeaders = headers;
  const req = new NextRequest(
    `https://${host}/api/feed/${path.join("/")}${init.search ?? ""}`,
    { headers },
  );
  return GET(req, { params: Promise.resolve({ path }) });
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-10-01T15:30:20Z") });
  state.gatePage = makeGate();
  state.page = makePage();
  state.passwordAuthorized = false;
  state.sessionEmail = null;
  state.getCalls = [];
});

afterEach(() => {
  vi.useRealTimers();
});

describe("GET /api/feed/[[...path]]", () => {
  test("serves RSS, Atom, and JSON feeds with single statusPage.get query and no Vary: Accept", async () => {
    const rss = await call(["rss"]);
    expect(rss.status).toBe(200);
    expect(rss.headers.get("content-type")).toBe(
      "application/xml; charset=utf-8",
    );
    expect(rss.headers.get("cache-control")).toBe(
      "public, max-age=0, s-maxage=30",
    );
    expect(rss.headers.get("vary")).toBeNull();
    expect(rss.headers.get("etag")).toMatch(/^"[0-9a-f]{64}"$/);
    const rssBody = await rss.text();
    expect(rssBody).toContain("Elevated latency");
    expect(rssBody).toContain(
      "<lastBuildDate>Thu, 01 Oct 2026 15:30:00 GMT</lastBuildDate>",
    );

    const atom = await call(["atom"]);
    expect(atom.status).toBe(200);
    expect(atom.headers.get("content-type")).toBe(
      "application/xml; charset=utf-8",
    );
    expect(await atom.text()).toContain("DB Upgrade");

    const json = await call(["acme", "en", "json"], { host: "www.stpg.dev" });
    expect(json.status).toBe(200);
    expect(json.headers.get("content-type")).toBe(
      "application/json; charset=utf-8",
    );
    const body = await json.json();
    expect(body.title).toBe("Acme Status");
    // The read time, not the maintenance scheduled for the next day.
    expect(body.updatedAt).toBe("2026-10-01T15:30:00.000Z");

    expect(state.getCalls).toHaveLength(3);
  });

  test("keeps the ETag within a minute and answers 304 Not Modified on If-None-Match", async () => {
    const first = await call(["json"]);
    vi.setSystemTime(new Date("2026-10-01T15:30:59Z"));
    const second = await call(["json"]);
    const etag = first.headers.get("etag") ?? "";
    expect(etag).toBe(second.headers.get("etag"));

    const notModified = await call(["json"], {
      headers: { "if-none-match": etag },
    });
    expect(notModified.status).toBe(304);
    expect(notModified.headers.get("etag")).toBe(etag);
    expect(notModified.headers.get("cache-control")).toBe(
      "public, max-age=0, s-maxage=30",
    );
    expect(await notModified.text()).toBe("");

    vi.setSystemTime(new Date("2026-10-01T15:31:00Z"));
    const nextMinute = await call(["json"]);
    expect((await nextMinute.json()).updatedAt).toBe(
      "2026-10-01T15:31:00.000Z",
    );
  });

  test("denies password, email-domain, and ip-restricted pages without calling statusPage.get", async () => {
    state.gatePage = makeGate({ accessType: "password" });
    const pwDenied = await call(["rss"]);
    expect(pwDenied.status).toBe(401);
    expect(pwDenied.headers.get("cache-control")).toBe("private, no-store");
    expect(await pwDenied.text()).not.toContain("Acme Status");
    expect(state.getCalls).toHaveLength(0);

    state.passwordAuthorized = true;
    const pwAllowed = await call(["rss"], { search: "?pw=secret" });
    expect(pwAllowed.status).toBe(200);
    expect(pwAllowed.headers.get("cache-control")).toBe("private, no-store");
    expect(state.getCalls).toHaveLength(1);

    state.getCalls = [];
    state.gatePage = makeGate({
      accessType: "email-domain",
      authEmailDomains: ["acme.com"],
    });
    const emailDenied = await call(["json"]);
    expect(emailDenied.status).toBe(403);
    expect(state.getCalls).toHaveLength(0);

    state.gatePage = makeGate({
      accessType: "ip-restriction",
      allowedIpRanges: ["10.0.0.0/8"],
    });
    const ipDenied = await call(["atom"], {
      headers: { "x-forwarded-for": "203.0.113.9" },
    });
    expect(ipDenied.status).toBe(403);
    expect(state.getCalls).toHaveLength(0);
  });

  test("serves an email-domain page to a matching session, uncached", async () => {
    state.gatePage = makeGate({
      accessType: "email-domain",
      authEmailDomains: ["acme.com"],
    });
    state.sessionEmail = "ops@acme.com";
    const allowed = await call(["json"]);
    expect(allowed.status).toBe(200);
    expect(allowed.headers.get("cache-control")).toBe("private, no-store");

    state.sessionEmail = "ops@other.com";
    expect((await call(["json"])).status).toBe(403);
  });

  test("decides ip restriction on the verified client ip", async () => {
    state.gatePage = makeGate({
      accessType: "ip-restriction",
      allowedIpRanges: ["10.0.0.0/8"],
    });
    const allowed = await call(["atom"], {
      headers: { "x-real-ip": "10.1.2.3" },
    });
    expect(allowed.status).toBe(200);
    expect(allowed.headers.get("cache-control")).toBe("private, no-store");

    const spoofed = await call(["atom"], {
      headers: { "x-real-ip": "203.0.113.9", "x-forwarded-for": "10.1.2.3" },
    });
    expect(spoofed.status).toBe(403);
  });

  test("returns 404 for invalid feed type or unresolved host", async () => {
    expect((await call(["xml"])).status).toBe(404);
    expect((await call(["rss"], { host: "www.stpg.dev" })).status).toBe(404);
  });
});
