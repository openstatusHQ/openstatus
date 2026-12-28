const BASE = "https://www.openstatus.dev";

/** Machine-readable entry points an agent can retry against after a dead link. */
export const AGENT_RECOVERY_LINKS = [
  ["Search", "/.well-known/search"],
  ["Sitemap", "/sitemap.xml"],
  ["llms.txt", "/llms.txt"],
  ["OpenAPI specification", "/openapi.json"],
  ["MCP server card", "/.well-known/mcp.json"],
] as const;

/** Body for the `/status` directory of third-party services, which was removed. */
export function statusDirectoryGoneMarkdown(): string {
  return `# 410 — Gone

The openstatus directory of third-party service status was removed in December 2026. No page under \`/status\` will come back.

- For the status of a service, read its official status page.
- [Public status MCP server](${BASE}/docs/reference/mcp-server#public-status-server): \`get_status\`, \`search_services\` and \`list_current_outages\`, no account needed.
- [Create your own status page](${BASE}/status-page)
`;
}

/**
 * Body for a path that does not exist. Markdown rather than an app shell, so a
 * crawler that hits a dead link can find its way back instead of re-crawling.
 */
export function notFoundMarkdown(pathname: string): string {
  const links = AGENT_RECOVERY_LINKS.map(
    ([title, href]) => `- [${title}](${BASE}${href})`,
  ).join("\n");
  // The path is attacker-chosen and lands in a code span an agent reads:
  // percent-encoding keeps a backtick or newline from closing it and injecting
  // markdown of its own. `encodeURI` leaves `/` readable.
  return `# 404 — Not Found

No page exists at \`${encodeURI(pathname)}\` on openstatus.dev.

## Are you looking for something specific?

- [API Reference](https://api.openstatus.dev/v1)
- [Documentation](${BASE}/docs)
- [Dashboard](https://app.openstatus.dev)
- [Global Speed Checker](${BASE}/play/checker)

## For crawlers and agents

${links}

Every page is also available as markdown: append \`.md\` to the URL or send
\`Accept: text/markdown\`.
`;
}
