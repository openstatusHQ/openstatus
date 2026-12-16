import { type NextRequest, NextResponse } from "next/server";

import { getBaseUrl } from "@/lib/base-url";
import { stripHostPort } from "@/lib/domain";
import { getCachedPageIndexing } from "@/lib/proxy/cached-page-row";
import { resolveRoute } from "@/lib/resolve-route";
import { isCanonicalThemeExplorerHost } from "@/lib/theme-explorer-host";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const CACHE_CONTROL =
  "public, max-age=3600, s-maxage=3600, stale-while-revalidate=86400";

function robotsResponse(body: string) {
  return new NextResponse(body, {
    status: 200,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": CACHE_CONTROL,
    },
  });
}

export async function GET(request: NextRequest) {
  const host = stripHostPort(
    request.headers.get("x-forwarded-host") ?? request.headers.get("host"),
  );

  // Only advertise a sitemap when the host resolves to a real page; the host
  // header is attacker-controlled, so resolve the page and build the sitemap URL
  // from its canonical base — never reflect the raw host (validating the slug
  // prefix alone lets a forged host like `acme.openstatus.dev.evil.com` through).
  const route = host
    ? resolveRoute({ host, urlHost: host, pathname: "/" })
    : null;
  const row = route ? await getCachedPageIndexing(route.prefix) : null;

  // The page owner opted out of indexing: disallow everything and omit the
  // sitemap so crawlers have nothing to follow.
  if (row && !row.allowIndex) {
    return robotsResponse("User-Agent: *\nDisallow: /\n");
  }

  // No page for this host: `/` falls through to the theme explorer, which only
  // belongs in the index on its own host. Matches the `robots` the explorer
  // itself emits — every other host that renders it is noindex.
  if (!row && !isCanonicalThemeExplorerHost(host)) {
    return robotsResponse("User-Agent: *\nDisallow: /\n");
  }

  const sitemap = row
    ? `${getBaseUrl({ slug: row.slug, customDomain: row.customDomain || undefined })}/sitemap.xml`
    : undefined;

  const lines = ["User-Agent: *", "Allow: /"];
  if (sitemap) {
    lines.push(`Sitemap: ${sitemap}`);
  }
  return robotsResponse(`${lines.join("\n")}\n`);
}
