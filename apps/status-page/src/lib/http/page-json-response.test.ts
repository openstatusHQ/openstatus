import { NextRequest } from "next/server";
import { beforeEach, describe, expect, test, vi } from "vitest";

// The gate decision (`evaluateMarkdownGate`) and client-ip resolution stay
// real; only the data sources around them are stubbed.
const state = vi.hoisted(() => ({
  page: null as Record<string, unknown> | null,
  passwordAuthorized: false,
  sessionEmail: null as string | null,
  requestHeaders: new Headers(),
}));

vi.mock("next/headers", () => ({
  headers: async () => state.requestHeaders,
  cookies: async () => ({ get: () => undefined }),
}));

vi.mock("@openstatus/services/public-status-page", () => ({
  getPublicStatusPageIndexing: async ({ input }: { input: { slug: string } }) =>
    state.page && input.slug === "acme" ? { slug: "acme" } : null,
}));

vi.mock("@/lib/auth", () => ({
  auth: async () =>
    state.sessionEmail ? { user: { email: state.sessionEmail } } : null,
}));

vi.mock("@/lib/trpc/server", () => ({
  trpc: {
    statusPage: {
      get: { queryOptions: (input: unknown) => ({ kind: "get", input }) },
      isPasswordAuthorized: {
        queryOptions: (input: unknown) => ({ kind: "password", input }),
      },
    },
  },
  getQueryClient: () => ({
    fetchQuery: async (options: { kind: string }) =>
      options.kind === "get" ? state.page : state.passwordAuthorized,
  }),
}));

const { GET: getStatus } = await import("@/app/api/status/[[...path]]/route");
const { GET: getV2 } = await import("@/app/api/v2/[[...path]]/route");

const PUBLIC_CACHE = "public, max-age=30, stale-while-revalidate=60";
const NO_STORE = "private, no-store";

function makePage(overrides: Record<string, unknown> = {}) {
  return {
    id: 3,
    title: "Acme Status",
    slug: "acme",
    customDomain: null,
    defaultTimezone: "UTC",
    status: "success",
    accessType: "public",
    authEmailDomains: null,
    allowedIpRanges: null,
    updatedAt: new Date("2026-06-19T11:00:00.000Z"),
    trackers: [
      {
        type: "component",
        order: 0,
        component: {
          id: 11,
          name: "Internal billing API",
          description: null,
          status: "success",
          createdAt: new Date("2026-01-01T00:00:00.000Z"),
          updatedAt: new Date("2026-01-01T00:00:00.000Z"),
        },
      },
    ],
    pageComponentGroups: [],
    statusReports: [],
    maintenances: [],
    ...overrides,
  };
}

function call(
  handler: typeof getV2,
  path: string[],
  init: { headers?: Record<string, string>; search?: string } = {},
) {
  const headers = new Headers({
    "x-forwarded-host": "acme.openstatus.dev",
    ...init.headers,
  });
  state.requestHeaders = headers;
  const request = new NextRequest(
    `https://acme.openstatus.dev/api/v2/${path.join("/")}${init.search ?? ""}`,
    { headers },
  );
  return handler(request, { params: Promise.resolve({ path }) });
}

beforeEach(() => {
  state.page = makePage();
  state.passwordAuthorized = false;
  state.sessionEmail = null;
});

describe("GET /api/v2 on a public page", () => {
  test("200 with the Statuspage payload, public cache and open CORS", async () => {
    const res = await call(getV2, ["summary.json"]);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe(
      "application/json; charset=utf-8",
    );
    expect(res.headers.get("cache-control")).toBe(PUBLIC_CACHE);
    expect(res.headers.get("access-control-allow-origin")).toBe("*");
    expect(res.headers.get("vary")).toBe("Accept");
    expect(res.headers.get("etag")).toMatch(/^"[0-9a-f]{64}"$/);
    const body = await res.json();
    expect(Object.keys(body).sort()).toEqual([
      "components",
      "incidents",
      "page",
      "scheduled_maintenances",
      "status",
    ]);
    expect(body.page.url).toBe("https://acme.openstatus.dev");
    expect(body.components[0].name).toBe("Internal billing API");
  });

  test("every endpoint answers", async () => {
    for (const path of [
      ["status.json"],
      ["components.json"],
      ["incidents.json"],
      ["incidents", "unresolved.json"],
      ["scheduled-maintenances.json"],
      ["scheduled-maintenances", "upcoming.json"],
      ["scheduled-maintenances", "active.json"],
    ]) {
      const res = await call(getV2, path);
      expect(res.status, path.join("/")).toBe(200);
    }
  });

  test("304 on a matching If-None-Match", async () => {
    const first = await call(getV2, ["status.json"]);
    const etag = first.headers.get("etag") ?? "";
    const res = await call(getV2, ["status.json"], {
      headers: { "if-none-match": etag },
    });
    expect(res.status).toBe(304);
    expect(res.headers.get("etag")).toBe(etag);
    expect(res.headers.get("cache-control")).toBe(PUBLIC_CACHE);
    expect(await res.text()).toBe("");
  });

  test("404 for an unknown endpoint or an unknown page", async () => {
    expect((await call(getV2, ["nope.json"])).status).toBe(404);
    state.page = null;
    const res = await call(getV2, ["summary.json"]);
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "Not Found" });
  });
});

// A denied response must carry no page content, and an allowed one must never
// take the public TTL or the wildcard CORS header.
describe.each([
  ["/api/v2", getV2, ["summary.json"]],
  ["/api/status", getStatus, ["summary.json"]],
] as const)("GET %s on a gated page", (_name, handler, path) => {
  async function expectDenied(res: Response, status: number) {
    expect(res.status).toBe(status);
    const text = await res.text();
    expect(text).not.toContain("Internal billing API");
    expect(Object.keys(JSON.parse(text))).toEqual(["error"]);
    expect(res.headers.get("access-control-allow-origin")).toBeNull();
    expect(res.headers.get("cache-control")).not.toBe(PUBLIC_CACHE);
    expect(res.headers.get("etag")).toBeNull();
  }

  function expectPrivate(res: Response) {
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe(NO_STORE);
    expect(res.headers.get("access-control-allow-origin")).toBeNull();
  }

  test("password page: 401 until the password is accepted", async () => {
    state.page = makePage({ accessType: "password" });
    await expectDenied(await call(handler, [...path]), 401);

    state.passwordAuthorized = true;
    expectPrivate(await call(handler, [...path], { search: "?pw=secret" }));
  });

  test("email-domain page: 403 without a session on an allowed domain", async () => {
    state.page = makePage({
      accessType: "email-domain",
      authEmailDomains: ["acme.com"],
    });
    await expectDenied(await call(handler, [...path]), 403);

    state.sessionEmail = "eve@example.com";
    await expectDenied(await call(handler, [...path]), 403);

    state.sessionEmail = "ada@acme.com";
    expectPrivate(await call(handler, [...path]));
  });

  test("ip-restricted page: 403 outside the range", async () => {
    state.page = makePage({
      accessType: "ip-restriction",
      allowedIpRanges: ["10.0.0.0/8"],
    });
    await expectDenied(
      await call(handler, [...path], {
        headers: { "x-forwarded-for": "203.0.113.9" },
      }),
      403,
    );
    await expectDenied(await call(handler, [...path]), 403);
  });
});
