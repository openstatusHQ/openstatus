import { getPublicStatusPageSitemap } from "@openstatus/services/public-status-page";
import { type NextRequest, NextResponse } from "next/server";

import { getBaseUrl } from "@/lib/base-url";
import { stripHostPort } from "@/lib/domain";
import { computeETag, isNotModified } from "@/lib/http/etag";
import { CRAWLER_CACHE_CONTROL } from "@/lib/http/public-cache-control";
import { resolveRoute } from "@/lib/resolve-route";

// One sitemap per host: a custom domain must never enumerate other tenants'
// pages.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function escapeXml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

function xmlResponse(
  request: NextRequest,
  entries: { url: string; lastModified?: string }[],
) {
  const urls = entries
    .map(
      ({ url, lastModified }) =>
        `<url><loc>${escapeXml(url)}</loc>${lastModified ? `<lastmod>${escapeXml(lastModified)}</lastmod>` : ""}</url>`,
    )
    .join("");
  const body = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls}</urlset>\n`;
  const etag = computeETag(body);
  const headers = {
    "Content-Type": "application/xml; charset=utf-8",
    "Cache-Control": CRAWLER_CACHE_CONTROL,
    ETag: etag,
  };
  if (isNotModified(request, etag)) {
    return new NextResponse(null, { status: 304, headers });
  }
  return new NextResponse(body, { status: 200, headers });
}

export async function GET(request: NextRequest) {
  const host = stripHostPort(
    request.headers.get("x-forwarded-host") ?? request.headers.get("host"),
  );
  const route = resolveRoute({ host, urlHost: host ?? "", pathname: "/" });
  if (!route) return xmlResponse(request, []);

  const data = await getPublicStatusPageSitemap({
    input: { slug: route.prefix },
  });
  if (!data) return xmlResponse(request, []);

  const baseUrl = getBaseUrl({
    slug: data.slug,
    customDomain: data.customDomain ?? undefined,
  });

  // Only the page itself carries a lastmod: its `updatedAt` does not move when a
  // report or maintenance does.
  const entries: { url: string; lastModified?: string }[] = [
    { url: baseUrl, lastModified: data.updatedAt?.toISOString() },
    { url: `${baseUrl}/events` },
  ];

  if (data.monitorIds.length > 0) {
    entries.push({ url: `${baseUrl}/monitors` });
  }

  for (const monitorId of data.monitorIds) {
    entries.push({ url: `${baseUrl}/monitors/${monitorId}` });
  }
  for (const reportId of data.reportIds) {
    entries.push({ url: `${baseUrl}/events/report/${reportId}` });
  }
  for (const maintenanceId of data.maintenanceIds) {
    entries.push({ url: `${baseUrl}/events/maintenance/${maintenanceId}` });
  }

  return xmlResponse(request, entries);
}
