import { NextRequest } from "next/server";
import { beforeEach, describe, expect, test, vi } from "vitest";

const state = vi.hoisted(() => ({
  indexingRow: null as {
    slug: string;
    customDomain: string;
    accessType: string;
    allowIndex: boolean;
  } | null,
  status: "operational",
  getStatusCalls: [] as string[],
  lookups: [] as string[],
}));

vi.mock("@openstatus/services/public-status-page", () => ({
  getPublicStatusPageIndexing: async (args: { input: { slug: string } }) => {
    state.lookups.push(args.input.slug);
    return state.indexingRow;
  },
  getPublicStatusPageProxyRow: async () => null,
}));

vi.mock("@openstatus/react", () => ({
  getStatus: async (slug: string) => {
    state.getStatusCalls.push(slug);
    return { status: state.status };
  },
}));

vi.mock("@openstatus/api/src/read-cache", () => ({
  cachedRead:
    <Params, Result>(
      _prefix: string,
      load: (params: Params) => Promise<Result>,
    ) =>
    (params: Params) =>
      load(params),
}));

const { GET } = await import("./route");

beforeEach(() => {
  state.indexingRow = {
    slug: "acme",
    customDomain: "status.acme.com",
    accessType: "public",
    allowIndex: true,
  };
  state.status = "operational";
  state.getStatusCalls = [];
  state.lookups = [];
});

describe("GET /api/badge/[[...path]]", () => {
  test("serves SVG v2 badge for subdomain host with CDN cache header", async () => {
    const req = new NextRequest("https://acme.openstatus.dev/api/badge/v2", {
      headers: { "x-forwarded-host": "acme.openstatus.dev" },
    });
    const res = await GET(req, { params: Promise.resolve({ path: ["v2"] }) });

    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/svg+xml");
    expect(res.headers.get("cache-control")).toBe(
      "public, max-age=0, s-maxage=15",
    );
    expect(await res.text()).toContain("All Systems Operational");
    expect(state.lookups).toEqual(["acme"]);
    expect(state.getStatusCalls).toEqual(["acme"]);
  });

  test("resolves custom domain to canonical slug", async () => {
    const req = new NextRequest("https://status.acme.com/api/badge/v2", {
      headers: { "x-forwarded-host": "status.acme.com" },
    });
    const res = await GET(req, { params: Promise.resolve({ path: ["v2"] }) });

    expect(res.status).toBe(200);
    expect(state.lookups).toEqual(["status.acme.com"]);
    expect(state.getStatusCalls).toEqual(["acme"]);
  });

  test("resolves path-based slug and locale prefix", async () => {
    const req = new NextRequest("https://www.stpg.dev/api/badge/acme/en/v2", {
      headers: { "x-forwarded-host": "www.stpg.dev" },
    });
    const res = await GET(req, {
      params: Promise.resolve({ path: ["acme", "en", "v2"] }),
    });

    expect(res.status).toBe(200);
    expect(state.lookups).toEqual(["acme"]);
    expect(state.getStatusCalls).toEqual(["acme"]);
  });

  test("serves PNG v1 badge when v2 suffix is absent", async () => {
    const req = new NextRequest("https://acme.openstatus.dev/api/badge", {
      headers: { "x-forwarded-host": "acme.openstatus.dev" },
    });
    const res = await GET(req, { params: Promise.resolve({ path: [] }) });

    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("image/png");
    expect(res.headers.get("cache-control")).toBe(
      "public, max-age=0, s-maxage=15",
    );
  });

  test("answers unknown for a missing page without calling the status API", async () => {
    vi.stubEnv("OPENSTATUS_API_URL", "http://server:3000");
    state.indexingRow = null;
    const req = new NextRequest("https://nope.openstatus.dev/api/badge/v2", {
      headers: { "x-forwarded-host": "nope.openstatus.dev" },
    });
    const res = await GET(req, { params: Promise.resolve({ path: ["v2"] }) });
    vi.unstubAllEnvs();

    expect(await res.text()).toContain("Unknown");
    expect(state.getStatusCalls).toEqual([]);
  });

  test("falls back to the small size for an unknown or prototype key", async () => {
    const svg = async (size: string) => {
      const req = new NextRequest(
        `https://acme.openstatus.dev/api/badge/v2?size=${size}`,
        { headers: { "x-forwarded-host": "acme.openstatus.dev" } },
      );
      const res = await GET(req, { params: Promise.resolve({ path: ["v2"] }) });
      return res.text();
    };
    const small = await svg("sm");
    expect(await svg("constructor")).toBe(small);
    expect(await svg("huge")).toBe(small);
    expect(await svg("xl")).not.toBe(small);
  });

  test("degrades gated pages to unknown with no-store cache control", async () => {
    state.indexingRow = {
      slug: "acme",
      customDomain: "",
      accessType: "password",
      allowIndex: true,
    };
    const req = new NextRequest("https://acme.openstatus.dev/api/badge/v2", {
      headers: { "x-forwarded-host": "acme.openstatus.dev" },
    });
    const res = await GET(req, { params: Promise.resolve({ path: ["v2"] }) });

    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.text()).toContain("Unknown");
    expect(state.getStatusCalls).toEqual([]);
  });
});
