import { NextRequest } from "next/server";
import { beforeEach, describe, expect, test, vi } from "vitest";

const state = vi.hoisted(() => ({
  row: null as {
    slug: string;
    customDomain: string;
    accessType: string;
    allowIndex: boolean;
  } | null,
}));

vi.mock("@openstatus/services/public-status-page", () => ({
  getPublicStatusPageIndexing: async () => state.row,
  getPublicStatusPageProxyRow: async () => null,
}));

const { GET } = await import("./route");

beforeEach(() => {
  state.row = {
    slug: "acme",
    customDomain: "",
    accessType: "public",
    allowIndex: true,
  };
});

describe("GET /robots.txt", () => {
  test("allows indexing and advertises canonical sitemap with 1h CDN cache", async () => {
    const req = new NextRequest("https://acme.openstatus.dev/robots.txt", {
      headers: { "x-forwarded-host": "acme.openstatus.dev" },
    });
    const res = await GET(req);

    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("text/plain; charset=utf-8");
    expect(res.headers.get("cache-control")).toBe(
      "public, max-age=3600, s-maxage=3600, stale-while-revalidate=86400",
    );
    expect(await res.text()).toBe(
      "User-Agent: *\nAllow: /\nSitemap: https://acme.openstatus.dev/sitemap.xml\n",
    );
  });

  test("disallows crawlers when allowIndex is false", async () => {
    state.row = {
      slug: "acme",
      customDomain: "",
      accessType: "public",
      allowIndex: false,
    };
    const req = new NextRequest("https://acme.openstatus.dev/robots.txt", {
      headers: { "x-forwarded-host": "acme.openstatus.dev" },
    });
    const res = await GET(req);

    expect(res.status).toBe(200);
    expect(await res.text()).toBe("User-Agent: *\nDisallow: /\n");
  });

  test("allows canonical theme explorer host without sitemap and disallows unresolved hosts", async () => {
    state.row = null;
    const explorerReq = new NextRequest(
      "https://themes.openstatus.dev/robots.txt",
      { headers: { "x-forwarded-host": "themes.openstatus.dev" } },
    );
    const explorerRes = await GET(explorerReq);
    expect(await explorerRes.text()).toBe("User-Agent: *\nAllow: /\n");

    const unknownReq = new NextRequest(
      "https://unknown.example.com/robots.txt",
      { headers: { "x-forwarded-host": "unknown.example.com" } },
    );
    const unknownRes = await GET(unknownReq);
    expect(await unknownRes.text()).toBe("User-Agent: *\nDisallow: /\n");
  });
});
