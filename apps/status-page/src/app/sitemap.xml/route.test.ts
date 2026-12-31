import { NextRequest } from "next/server";
import { beforeEach, describe, expect, test, vi } from "vitest";

const state = vi.hoisted(() => ({
  lookups: [] as string[],
  sitemap: null as {
    slug: string;
    customDomain: string | null;
    updatedAt: Date | null;
    monitorIds: number[];
    reportIds: number[];
    maintenanceIds: number[];
  } | null,
}));

vi.mock("@openstatus/services/public-status-page", () => ({
  getPublicStatusPageSitemap: async (args: { input: { slug: string } }) => {
    state.lookups.push(args.input.slug);
    return state.sitemap;
  },
}));

const { GET } = await import("./route");

beforeEach(() => {
  state.lookups = [];
  state.sitemap = {
    slug: "acme",
    customDomain: "status.acme.com",
    updatedAt: new Date("2026-11-01T00:00:00.000Z"),
    monitorIds: [11],
    reportIds: [21],
    maintenanceIds: [31],
  };
});

describe("GET /sitemap.xml", () => {
  test("renders XML urlset with CDN cache for public indexable page", async () => {
    const req = new NextRequest("https://status.acme.com/sitemap.xml", {
      headers: { "x-forwarded-host": "status.acme.com" },
    });
    const res = await GET(req);

    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe(
      "application/xml; charset=utf-8",
    );
    expect(res.headers.get("cache-control")).toBe(
      "public, max-age=0, s-maxage=300",
    );
    const body = await res.text();
    expect(body).toContain("<loc>https://status.acme.com</loc>");
    expect(body).toContain("<loc>https://status.acme.com/events</loc>");
    expect(body).toContain("<loc>https://status.acme.com/monitors</loc>");
    expect(body).toContain("<loc>https://status.acme.com/monitors/11</loc>");
    expect(body).toContain(
      "<loc>https://status.acme.com/events/report/21</loc>",
    );
    expect(body).toContain(
      "<loc>https://status.acme.com/events/maintenance/31</loc>",
    );
    expect(body.match(/<lastmod>[^<]*<\/lastmod>/g)).toEqual([
      "<lastmod>2026-11-01T00:00:00.000Z</lastmod>",
    ]);
    expect(state.lookups).toEqual(["status.acme.com"]);

    const etag = res.headers.get("etag") ?? "";
    const notModified = await GET(
      new NextRequest("https://status.acme.com/sitemap.xml", {
        headers: {
          "x-forwarded-host": "status.acme.com",
          "if-none-match": etag,
        },
      }),
    );
    expect(notModified.status).toBe(304);
    expect(notModified.headers.get("etag")).toBe(etag);
  });

  test("returns empty urlset when page is gated, noindex, or missing", async () => {
    state.sitemap = null;
    const req = new NextRequest("https://acme.openstatus.dev/sitemap.xml", {
      headers: { "x-forwarded-host": "acme.openstatus.dev" },
    });
    const res = await GET(req);

    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe(
      "public, max-age=0, s-maxage=300",
    );
    expect(await res.text()).toBe(
      '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"></urlset>\n',
    );
  });
});
