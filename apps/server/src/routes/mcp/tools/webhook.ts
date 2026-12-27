import type {
  McpServer,
  RegisteredTool,
} from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ServiceContext } from "@openstatus/services";
import {
  createWebhookEndpointTool,
  deleteWebhookEndpointTool,
  getEventTool,
  listEventTypesTool,
  listEventsTool,
  listWebhookDeliveriesTool,
  listWebhookEndpointsTool,
  replayWebhookDeliveryTool,
  sendWebhookTestEventTool,
  updateWebhookEndpointTool,
} from "@openstatus/services/agent-tools";

import { registerRegistryTools } from "./registry-adapter";

export function registerWebhookTools(
  server: McpServer,
  ctx: ServiceContext,
): Map<string, RegisteredTool> {
  return registerRegistryTools(server, ctx, [
    listEventTypesTool,
    listEventsTool,
    getEventTool,
    listWebhookEndpointsTool,
    createWebhookEndpointTool,
    updateWebhookEndpointTool,
    deleteWebhookEndpointTool,
    listWebhookDeliveriesTool,
    replayWebhookDeliveryTool,
    sendWebhookTestEventTool,
  ]);
}
