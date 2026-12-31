import { NextRequest } from "next/server";
import { beforeEach, describe, expect, test, vi } from "vitest";

const state = vi.hoisted(() => ({
  lookups: [] as string[],
  row: null as {
    slug: string;
    customDomain: string;
    accessType: string;
    allowIndex: boolean;
  } | null,
}));

vi.mock("@openstatus/services/public-status-page", () => ({
  getPublicStatusPageIndexing: async (args: { input: { slug: string } }) => {
    state.lookups.push(args.input.slug);
    return state.row;
  },
  getPublicStatusPageProxyRow: async () => null,
}));

const { GET } = await import("./route");

beforeEach(() => {
  state.lookups = [];
  state.row = {
    slug: "acme",
    customDomain: "",
    accessType: "public",
    allowIndex: true,
  };
});

describe("GET /robots.txt", () => {
  test("allows indexing and advertises canonical sitemap with CDN cache", async () => {
    const req = new NextRequest("https://acme.openstatus.dev/robots.txt", {
      headers: { "x-forwarded-host": "acme.openstatus.dev" },
    });
    const res = await GET(req);

    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("text/plain; charset=utf-8");
    expect(res.headers.get("cache-control")).toBe(
      "public, max-age=0, s-maxage=300",
    );
    expect(await res.text()).toBe(
      "User-Agent: *\nAllow: /\nSitemap: https://acme.openstatus.dev/sitemap.xml\n",
    );
    expect(state.lookups).toEqual(["acme"]);
  });

  test("never reflects a forged host in the sitemap URL", async () => {
    const forged = "acme.openstatus.dev.evil.com";
    const req = new NextRequest(`https://${forged}/robots.txt`, {
      headers: { "x-forwarded-host": forged },
    });
    const body = await (await GET(req)).text();

    expect(state.lookups).toHaveLength(1);
    expect(body).toContain("Sitemap: https://acme.openstatus.dev/sitemap.xml");
    expect(body).not.toContain("evil.com");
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
