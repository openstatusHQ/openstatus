// The `/status` directory of third-party services was removed in December
// 2026. Its ~89,000 URLs answer 410 rather than 404 or a redirect: "gone on
// purpose" is what drops them from a search index fastest, and a redirect to
// a product page would read as a soft 404. The data is still served to
// assistants by the MCP server at `/mcp/status`.
import { BASE_URL } from "@/lib/metadata/shared-metadata";

const BODY = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>This page has been removed | openstatus</title>
<style>
:root { color-scheme: light dark; }
body { margin: 0; font: 16px/1.6 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }
main { max-width: 40rem; margin: 0 auto; padding: 4rem 0.75rem; }
h1 { font-size: 1rem; margin: 0 0 0.75rem; }
p { margin: 0 0 0.75rem; }
a { color: inherit; }
</style>
</head>
<body>
<main>
<h1>This page has been removed</h1>
<p>The openstatus directory of third-party service status was retired in December 2026. For the status of a service, check its official status page.</p>
<p>AI assistants can still ask "is it down?" through the <a href="${BASE_URL}/docs/reference/mcp-server#public-status-server">public status MCP server</a>.</p>
<p>Running a service yourself? <a href="${BASE_URL}/status-page">Create your own status page</a> with openstatus.</p>
<p><a href="${BASE_URL}/">Back to openstatus</a></p>
</main>
</body>
</html>
`;

export function GET() {
  return new Response(BODY, {
    status: 410,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      // The answer never changes, and crawlers will ask for every old URL.
      "Cache-Control": "public, max-age=3600, s-maxage=86400",
      "X-Robots-Tag": "noindex",
      // The same URL answers markdown when asked (`/api/markdown`).
      Vary: "Accept, Accept-Encoding",
    },
  });
}
