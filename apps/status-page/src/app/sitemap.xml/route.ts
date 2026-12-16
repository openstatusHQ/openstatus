import { getPublicStatusPageSitemap } from "@openstatus/services/public-status-page";
import { type NextRequest, NextResponse } from "next/server";

import { getBaseUrl } from "@/lib/base-url";
import { stripHostPort } from "@/lib/domain";
import { resolveRoute } from "@/lib/resolve-route";

// One sitemap per host: a custom domain must never enumerate other tenants'
// pages.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const CACHE_CONTROL =
  "public, max-age=3600, s-maxage=3600, stale-while-revalidate=86400";

function escapeXml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

function xmlResponse(entries: { url: string; lastModified?: string }[]) {
  const urls = entries
    .map(
      ({ url, lastModified }) =>
        `<url><loc>${escapeXml(url)}</loc>${lastModified ? `<lastmod>${escapeXml(lastModified)}</lastmod>` : ""}</url>`,
    )
    .join("");
  const body = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls}</urlset>\n`;
  return new NextResponse(body, {
    status: 200,
    headers: {
      "Content-Type": "application/xml; charset=utf-8",
      "Cache-Control": CACHE_CONTROL,
    },
  });
}

export async function GET(request: NextRequest) {
  const host = stripHostPort(
    request.headers.get("x-forwarded-host") ?? request.headers.get("host"),
  );
  const route = resolveRoute({ host, urlHost: host ?? "", pathname: "/" });
  if (!route) return xmlResponse([]);

  const data = await getPublicStatusPageSitemap({
    input: { slug: route.prefix },
  });
  if (!data) return xmlResponse([]);

  const baseUrl = getBaseUrl({
    slug: data.slug,
    customDomain: data.customDomain ?? undefined,
  });
  const lastModified = data.updatedAt?.toISOString();

  const entries: { url: string; lastModified?: string }[] = [
    { url: baseUrl, lastModified },
    { url: `${baseUrl}/events`, lastModified },
  ];

  if (data.monitorIds.length > 0) {
    entries.push({ url: `${baseUrl}/monitors`, lastModified });
  }

  for (const monitorId of data.monitorIds) {
    entries.push({ url: `${baseUrl}/monitors/${monitorId}`, lastModified });
  }
  for (const reportId of data.reportIds) {
    entries.push({
      url: `${baseUrl}/events/report/${reportId}`,
      lastModified,
    });
  }
  for (const maintenanceId of data.maintenanceIds) {
    entries.push({
      url: `${baseUrl}/events/maintenance/${maintenanceId}`,
      lastModified,
    });
  }

  return xmlResponse(entries);
}
