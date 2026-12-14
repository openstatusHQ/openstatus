// Public, no-login MCP server for third-party service status. The workspace
// server (OAuth, tools that read and write a workspace) lives at
// https://api.openstatus.dev/mcp; `/mcp` here only points clients to it.
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { Events, setupAnalytics } from "@openstatus/analytics";
import { after } from "next/server";

import { createStatusMcpServer } from "@/lib/mcp/status-server";
import {
  type RateLimitTier,
  getClientIP,
  rateLimitMessage,
  ratelimitTiers,
  retryAfterHeader,
  tieredRateLimitHeaders,
} from "@/lib/ratelimit";

// tRPC server helpers and the database client need Node.
export const runtime = "nodejs";
export const maxDuration = 30;

/**
 * Assistants call from shared data-center addresses, so one IP can stand for
 * many people: the limits stop a runaway loop, not ordinary use.
 */
export const STATUS_MCP_RATE_LIMIT_TIERS: RateLimitTier[] = [
  { name: "burst", window: 60, limit: 60 },
  { name: "sustained", window: 3600, limit: 1000 },
];

type RpcId = string | number | null;

function rpcError(
  status: number,
  code: number,
  message: string,
  id: RpcId = null,
  headers?: Record<string, string>,
) {
  return Response.json(
    { jsonrpc: "2.0", id, error: { code, message } },
    { status, headers },
  );
}

/** The JSON-RPC call in a body, as event properties. */
function rpcCall(body: unknown): Record<string, unknown> | null {
  if (typeof body !== "object" || body === null) return null;
  const { method, params } = body as { method?: unknown; params?: unknown };
  if (typeof method !== "string") return null;
  const { name, clientInfo } = (params ?? {}) as {
    name?: unknown;
    clientInfo?: { name?: unknown; version?: unknown };
  };
  return {
    method,
    ...(typeof name === "string" ? { tool: name } : {}),
    // Only `initialize` names the assistant; the user agent covers the rest.
    ...(typeof clientInfo?.name === "string"
      ? { client: clientInfo.name.slice(0, 100) }
      : {}),
    ...(typeof clientInfo?.version === "string"
      ? { clientVersion: clientInfo.version.slice(0, 50) }
      : {}),
  };
}

/**
 * Same `mcp_request` event the workspace server emits, with
 * `authenticated: false`, so both servers are countable side by side.
 */
function track(request: Request, body: unknown) {
  const call = rpcCall(body);
  if (!call) return;
  const userAgent = request.headers.get("user-agent") ?? undefined;
  after(async () => {
    try {
      const analytics = await setupAnalytics({
        source: "mcp",
        location: request.headers.get("x-forwarded-for") ?? undefined,
        userAgent,
      });
      await analytics.track({
        ...Events.McpRequest,
        ...call,
        authenticated: false,
        server: "status",
        ...(userAgent ? { clientUserAgent: userAgent.slice(0, 200) } : {}),
      });
    } catch (error) {
      console.warn("[status mcp] analytics failed", error);
    }
  });
}

export async function POST(request: Request) {
  // Read the body here so an error envelope can mirror the request `id`, and
  // hand it to the transport so it is not parsed twice.
  let parsedBody: unknown;
  let id: RpcId = null;
  try {
    parsedBody = await request.json();
  } catch {
    return rpcError(400, -32700, "Parse error: invalid JSON");
  }
  // One call per request keeps the rate limit honest: a batch would carry
  // many tool calls past it as a single request.
  if (Array.isArray(parsedBody)) {
    return rpcError(400, -32600, "Batch requests are not supported.");
  }
  const candidate = (parsedBody as { id?: unknown } | null)?.id;
  if (typeof candidate === "string" || typeof candidate === "number") {
    id = candidate;
  }

  try {
    // Requests with no address share one bucket instead of going unmetered.
    const ip = getClientIP(request.headers) ?? "unknown";
    const rl = await ratelimitTiers(
      `mcp-status:${ip}`,
      STATUS_MCP_RATE_LIMIT_TIERS,
    );
    if (!rl.success) {
      return rpcError(429, -32000, rateLimitMessage(rl.tier), id, {
        ...tieredRateLimitHeaders(rl),
        ...retryAfterHeader(rl),
      });
    }
  } catch (error) {
    // The limiter being down must not take a read-only endpoint with it.
    console.warn("[status mcp] rate limit unavailable", error);
  }

  track(request, parsedBody);

  // Stateless: a fresh server and transport per request, and a plain JSON
  // response since no tool streams.
  const server = createStatusMcpServer();
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });
  try {
    await server.connect(transport);
    return await transport.handleRequest(request, { parsedBody });
  } catch (error) {
    console.error("[status mcp] request failed", error);
    return rpcError(200, -32603, "Internal error", id);
  }
}

/**
 * Stateless mode has no server-initiated stream to listen on and no session
 * to end, so both answer 405 as the spec asks. A browser gets the docs.
 */
export function GET(request: Request) {
  const accept = request.headers.get("accept") ?? "";
  if (accept.includes("text/html")) {
    return Response.redirect(
      new URL("/docs/reference/mcp-server#public-status-server", request.url),
      302,
    );
  }
  return methodNotAllowed();
}

export function DELETE() {
  return methodNotAllowed();
}

function methodNotAllowed() {
  return rpcError(405, -32000, "Method not allowed.", null, { Allow: "POST" });
}
