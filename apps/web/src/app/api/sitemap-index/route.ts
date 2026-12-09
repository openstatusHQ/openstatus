import {
  listComponentEntries,
  sitemapIds,
  sitemapIndexXml,
} from "@/lib/sitemap";

// The component list is read through uncached fetches (Redis, Tinybird), which
// would otherwise turn this prerendered route into an on-demand one.
export const dynamic = "force-static";
export const revalidate = 3600;

export async function GET() {
  const components = await listComponentEntries();
  return new Response(sitemapIndexXml(sitemapIds(components.length)), {
    headers: {
      "Content-Type": "application/xml",
      "Cache-Control":
        "public, max-age=3600, s-maxage=3600, stale-while-revalidate=3600",
    },
  });
}
