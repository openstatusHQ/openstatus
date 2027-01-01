/**
 * Fails when a hand-kept list of agent tools drifts from the registry
 * (`packages/services/src/agent-tools/index.ts`): the confirmation lists in the
 * MCP instructions, the Slack approval list, the tables and counts in both
 * `mcp-server.mdx` pages, the list on the dashboard MCP page, and the MCP
 * analytics maps: every write tool has an event in `TOOL_EVENTS` or is listed
 * in `MCP_UNTRACKED_TOOLS`.
 *
 * A text scan, like check-scopes.mts. Runs on node's native type stripping.
 */

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const TOOLS_DIR = "packages/services/src/agent-tools";
const PROMPT = `${TOOLS_DIR}/prompt.ts`;
const SLACK_PROMPT = "apps/server/src/routes/slack/system-prompt.ts";
const DOCS_PAGE = "apps/web/src/content/pages/docs/reference/mcp-server.mdx";
const PRODUCT_PAGE =
  "apps/web/src/content/pages/product/tooling/mcp-server.mdx";
const DASHBOARD_PAGE = "apps/dashboard/src/app/(dashboard)/agents/mcp/page.tsx";
const MCP_ANALYTICS = "apps/server/src/routes/mcp/analytics.ts";

// Registered by the MCP server itself, not through the registry.
const MCP_ONLY_TOOLS = ["submit_feedback"];
// Public content tools: not scoped to a workspace, so left out of those counts.
const CONTENT_TOOLS = [
  "search_docs",
  "get_doc_page",
  "search_content",
  "get_content_page",
];
const AUDIT_TOOLS = ["list_audit_logs", "get_audit_log"];

const read = (file: string) => readFileSync(join(REPO_ROOT, file), "utf8");

function between(text: string, start: string, end: string, file: string) {
  const from = text.indexOf(start);
  const to = from === -1 ? -1 : text.indexOf(end, from + start.length);
  if (to === -1) throw new Error(`${file}: no "${start}" … "${end}" block`);
  return text.slice(from + start.length, to);
}

const toolNames = (text: string) =>
  new Set([...text.matchAll(/\b[a-z]+(?:_[a-z]+)+\b/g)].map((m) => m[0]));

function registry(): Set<string> {
  const body = between(
    read(`${TOOLS_DIR}/index.ts`),
    "export const agentTools = {",
    "} satisfies",
    `${TOOLS_DIR}/index.ts`,
  );
  return new Set([...body.matchAll(/^\s+(\w+): \w+,$/gm)].map((m) => m[1]));
}

/** Tool name → a field of its descriptor, pairing each `name` with the first match after it. */
function fieldByName(field: RegExp): Map<string, string> {
  const files = execFileSync("git", ["ls-files", TOOLS_DIR], {
    cwd: REPO_ROOT,
    encoding: "utf8",
  })
    .split("\n")
    .filter((f) => f.endsWith(".ts") && !f.includes("__tests__"));
  const map = new Map<string, string>();
  for (const file of files) {
    let pending: string | undefined;
    for (const line of read(file).split("\n")) {
      const name = /^\s*name: "(\w+)"/.exec(line);
      if (name) pending = name[1];
      const value = field.exec(line);
      if (value && pending) {
        map.set(pending, value[1]);
        pending = undefined;
      }
    }
  }
  return map;
}

// Mirrors `isReadScope` in packages/db/src/schema/api-keys/constants.ts.
const isReadScope = (scope: string) =>
  scope === "read" || scope === "any" || scope.endsWith(":read");

const problems: string[] = [];

function same(label: string, actual: Set<string>, expected: Set<string>) {
  const missing = [...expected].filter((n) => !actual.has(n)).sort();
  const stale = [...actual].filter((n) => !expected.has(n)).sort();
  if (missing.length > 0) problems.push(`${label}: add ${missing.join(", ")}`);
  if (stale.length > 0) problems.push(`${label}: remove ${stale.join(", ")}`);
}

function count(label: string, text: string, pattern: RegExp, expected: number) {
  const found = pattern.exec(text)?.[1];
  if (found === undefined) {
    problems.push(`${label}: sentence not found (${pattern.source})`);
  } else if (Number(found) !== expected) {
    problems.push(`${label}: says ${found}, the registry has ${expected}`);
  }
}

const registered = registry();
const destructive = fieldByName(/^\s*destructive: (true|false)/);
const scopes = fieldByName(/^\s*scope: "([\w:]+)"/);
// Tools the surfaces that run a model under a person's identity leave out.
const offTurn = fieldByName(/^\s*agentTurn: (false)/);
for (const name of registered) {
  if (!destructive.has(name)) {
    problems.push(`registry: no \`destructive\` flag found for ${name}`);
  }
  if (!scopes.has(name)) {
    problems.push(`registry: no \`scope\` found for ${name}`);
  }
}
const writes = new Set(
  [...registered].filter((n) => destructive.get(n) === "true"),
);
const everyTool = new Set([...registered, ...MCP_ONLY_TOOLS]);
const workspaceTools = new Set(
  [...registered].filter((n) => !CONTENT_TOOLS.includes(n)),
);

// MCP instructions: every confirmed write is public or internal, never both.
const prompt = read(PROMPT);
const list = (name: string) =>
  toolNames(between(prompt, `const ${name} = [`, "];", PROMPT));
const publicWrites = list("PUBLIC_WRITE_TOOLS");
const internalWrites = list("INTERNAL_WRITE_TOOLS");
same(
  `${PROMPT} PUBLIC_WRITE_TOOLS + INTERNAL_WRITE_TOOLS`,
  new Set([...publicWrites, ...internalWrites]),
  writes,
);
for (const name of publicWrites) {
  if (internalWrites.has(name)) {
    problems.push(`${PROMPT}: ${name} is in both write lists`);
  }
}
for (const name of list("NOTIFY_TOOLS")) {
  if (!publicWrites.has(name)) {
    problems.push(`${PROMPT} NOTIFY_TOOLS: ${name} is not a public write`);
  }
}

// Slack: a write is in the approval list, or covered by the incident section.
const slack = read(SLACK_PROMPT);
const approvalList = toolNames(
  between(slack, "Calling a write tool (", ")", SLACK_PROMPT),
);
const incidentSection = toolNames(
  between(slack, "const INCIDENT_SECTION = `", "`;", SLACK_PROMPT),
);
for (const name of approvalList) {
  if (!writes.has(name)) {
    problems.push(`${SLACK_PROMPT} approval list: remove ${name}`);
  }
}
for (const name of writes) {
  if (offTurn.has(name)) continue;
  if (!approvalList.has(name) && !incidentSection.has(name)) {
    problems.push(`${SLACK_PROMPT} approval list: add ${name}`);
  }
}

// Docs reference: one row per tool, and the counts in the intro sentence.
const docs = read(DOCS_PAGE);
const docsTools = docs.slice(docs.indexOf("\n## Tools"));
same(
  `${DOCS_PAGE} tool tables`,
  new Set([...docsTools.matchAll(/^\| `(\w+)`/gm)].map((m) => m[1])),
  everyTool,
);
count(`${DOCS_PAGE} total`, docs, /exposes (\d+) tools/, everyTool.size);
count(
  `${DOCS_PAGE} without audit-log`,
  docs,
  /\((\d+) on plans without the `audit-log` feature\)/,
  everyTool.size - AUDIT_TOOLS.length,
);
count(
  `${DOCS_PAGE} workspace-scoped`,
  docs,
  /(\d+) scoped to the workspace/,
  workspaceTools.size,
);
count(
  `${DOCS_PAGE} content`,
  docs,
  /(\d+) public content tools/,
  CONTENT_TOOLS.length,
);

// Product page: the read/write table and the count, stated twice.
const product = read(PRODUCT_PAGE);
same(
  `${PRODUCT_PAGE} table`,
  toolNames(
    between(product, "## What you can do", "\n## ", PRODUCT_PAGE)
      .split("\n")
      .filter((row) => row.startsWith("|"))
      .join("\n"),
  ),
  workspaceTools,
);
for (const match of product.matchAll(/exposes (\d+) tools scoped/g)) {
  if (Number(match[1]) !== workspaceTools.size) {
    problems.push(
      `${PRODUCT_PAGE}: says ${match[1]} tools, the registry has ${workspaceTools.size}`,
    );
  }
}

// Dashboard MCP page.
const dashboard = read(DASHBOARD_PAGE);
same(
  `${DASHBOARD_PAGE} tools`,
  toolNames(between(dashboard, "const tools = [", "\n];", DASHBOARD_PAGE)),
  everyTool,
);

// MCP analytics: a tool that needs a write scope has an event, or is listed
// as sending none. `destructive` is not the test: add_incident_note writes
// without it.
const analytics = read(MCP_ANALYTICS);
const tracked = new Set(
  [
    ...between(
      analytics,
      "export const TOOL_EVENTS",
      "\n  };",
      MCP_ANALYTICS,
    ).matchAll(/^\s+(\w+): Events\./gm),
  ].map((m) => m[1]),
);
const untracked = toolNames(
  between(
    analytics,
    "MCP_UNTRACKED_TOOLS = new Set<string>([",
    "]);",
    MCP_ANALYTICS,
  ),
);
same(
  `${MCP_ANALYTICS} TOOL_EVENTS or MCP_UNTRACKED_TOOLS`,
  new Set([...tracked, ...untracked]),
  new Set([
    ...[...registered].filter((n) => !isReadScope(scopes.get(n) ?? "")),
    ...MCP_ONLY_TOOLS,
  ]),
);
for (const name of untracked) {
  if (tracked.has(name)) {
    problems.push(
      `${MCP_ANALYTICS}: ${name} is tracked and listed as untracked`,
    );
  }
}

if (problems.length > 0) {
  console.error("Agent tool lists are out of date:");
  for (const p of problems) console.error(`  ${p}`);
  process.exit(1);
}
console.log(`Agent tool lists match the registry (${everyTool.size} tools).`);
