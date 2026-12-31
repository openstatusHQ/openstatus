import type {
  McpServer,
  RegisteredTool,
} from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ServiceContext } from "@openstatus/services";
import {
  discardDraftTool,
  getDraftTool,
  listDraftsTool,
  publishDraftTool,
  updateDraftTool,
} from "@openstatus/services/agent-tools";

import { registerRegistryTools } from "./registry-adapter";

/**
 * A `draft` credential sees the first four; `publish_draft` needs `write`,
 * so it is never listed for one (docs/DRAFTS.md).
 */
export function registerDraftTools(
  server: McpServer,
  ctx: ServiceContext,
): Map<string, RegisteredTool> {
  return registerRegistryTools(server, ctx, [
    listDraftsTool,
    getDraftTool,
    updateDraftTool,
    discardDraftTool,
    publishDraftTool,
  ]);
}
