export const STATUS_MCP_URL = "https://www.openstatus.dev/mcp/status";

/** The prompt a reader pastes into an assistant to ask about this page's subject. */
export function statusMcpPrompt(
  subject: { service: string; component?: string } | null,
): string {
  const connect = `Connect to the MCP server at ${STATUS_MCP_URL} (no login needed)`;
  if (!subject) {
    return `${connect} and use list_current_outages to tell me which services are having issues right now.`;
  }
  if (subject.component) {
    return `${connect} and use get_status with service "${subject.service}" and component "${subject.component}" to tell me whether it is down right now.`;
  }
  return `${connect} and use get_status with service "${subject.service}" to tell me whether it is down right now.`;
}
