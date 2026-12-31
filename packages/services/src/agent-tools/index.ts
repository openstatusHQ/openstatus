import { z } from "zod";

import type { ServiceContext } from "../context";
import { ForbiddenError, NotFoundError } from "../errors";
import { isFeatureEnabled } from "../features";
import type { Workspace } from "../types";
import { getAuditLogTool, listAuditLogsTool } from "./audit";
import { getContentPageTool, searchContentTool } from "./content";
import { getDocPageTool, searchDocsTool } from "./docs";
import {
  discardDraftTool,
  getDraftTool,
  listDraftsTool,
  publishDraftTool,
  updateDraftTool,
} from "./draft";
import {
  createEnvironmentVariableTool,
  listEnvironmentVariablesTool,
  updateEnvironmentVariableTool,
} from "./environment-variable";
import { getEventTool, listEventsTool, listEventTypesTool } from "./event";
import {
  addIncidentNoteTool,
  approvePostmortemTool,
  declareIncidentTool,
  draftPostmortemTool,
  getIncidentTool,
  getPostmortemTool,
  listIncidentsTool,
  resolveIncidentTool,
  setIncidentStatusTool,
  updateIncidentTool,
} from "./incident";
import {
  addMaintenanceUpdateTool,
  createMaintenanceTool,
  deleteMaintenanceUpdateTool,
  getMaintenanceTool,
  listMaintenancesTool,
  updateMaintenanceTool,
  updateMaintenanceUpdateTool,
} from "./maintenance";
import {
  createMonitorTool,
  getMonitorStatusTool,
  getMonitorSummaryTool,
  getMonitorTool,
  getResponseLogTool,
  listMonitorsTool,
  listResponseLogsTool,
  updateMonitorTool,
} from "./monitor";
import { listNotificationsTool } from "./notification";
import {
  createStatusPageTool,
  listStatusPagesTool,
  updateStatusPageTool,
} from "./page";
import {
  addPageComponentTool,
  listPageComponentsTool,
  updatePageComponentTool,
} from "./page-component";
import {
  createComponentGroupTool,
  updateComponentGroupTool,
} from "./page-component-group";
import {
  createPlaybookTool,
  getPlaybookTool,
  listPlaybooksTool,
  updatePlaybookTool,
} from "./playbook";
import { listPrivateLocationsTool } from "./private-location";
import {
  addStatusReportUpdateTool,
  createStatusReportTool,
  deleteStatusReportUpdateTool,
  getStatusReportTool,
  listStatusReportsTool,
  resolveStatusReportTool,
  updateStatusReportTool,
  updateStatusReportUpdateTool,
} from "./status-report";
import type { AgentToolRegistry, AnyAgentTool, ApprovalBefore } from "./types";
import {
  createWebhookEndpointTool,
  deleteWebhookEndpointTool,
  listWebhookDeliveriesTool,
  listWebhookEndpointsTool,
  replayWebhookDeliveryTool,
  sendWebhookTestEventTool,
  updateWebhookEndpointTool,
} from "./webhook";
import { getWorkspaceTool } from "./workspace";

export { getAuditLogTool, listAuditLogsTool } from "./audit";
export {
  DRAFT_NOTE,
  type DraftToolOutput,
  draftToolOutput,
  draftUrl,
  toDraftToolOutput,
} from "./draft-output";
export {
  discardDraftTool,
  getDraftTool,
  listDraftsTool,
  publishDraftTool,
  updateDraftTool,
} from "./draft";
export { getContentPageTool, searchContentTool } from "./content";
export { getDocPageTool, searchDocsTool } from "./docs";
export {
  createEnvironmentVariableTool,
  listEnvironmentVariablesTool,
  updateEnvironmentVariableTool,
} from "./environment-variable";
export { getEventTool, listEventsTool, listEventTypesTool } from "./event";
export {
  addIncidentNoteTool,
  approvePostmortemTool,
  declareIncidentTool,
  draftPostmortemTool,
  getIncidentTool,
  getPostmortemTool,
  listIncidentsTool,
  resolveIncidentTool,
  setIncidentStatusTool,
  updateIncidentTool,
} from "./incident";
export {
  addMaintenanceUpdateTool,
  createMaintenanceTool,
  deleteMaintenanceUpdateTool,
  getMaintenanceTool,
  listMaintenancesTool,
  updateMaintenanceTool,
  updateMaintenanceUpdateTool,
} from "./maintenance";
export {
  createMonitorTool,
  getMonitorStatusTool,
  getMonitorSummaryTool,
  getMonitorTool,
  getResponseLogTool,
  listMonitorsTool,
  listResponseLogsTool,
  updateMonitorTool,
} from "./monitor";
export { listNotificationsTool } from "./notification";
export {
  createStatusPageTool,
  listStatusPagesTool,
  updateStatusPageTool,
} from "./page";
export {
  addPageComponentTool,
  listPageComponentsTool,
  updatePageComponentTool,
} from "./page-component";
export {
  createComponentGroupTool,
  updateComponentGroupTool,
} from "./page-component-group";
export {
  createPlaybookTool,
  getPlaybookTool,
  listPlaybooksTool,
  updatePlaybookTool,
} from "./playbook";
export { listPrivateLocationsTool } from "./private-location";
export { getWorkspaceTool } from "./workspace";
export {
  addStatusReportUpdateTool,
  createStatusReportTool,
  deleteStatusReportUpdateTool,
  getStatusReportTool,
  listStatusReportsTool,
  resolveStatusReportTool,
  updateStatusReportTool,
  updateStatusReportUpdateTool,
} from "./status-report";
export {
  createWebhookEndpointTool,
  deleteWebhookEndpointTool,
  listWebhookDeliveriesTool,
  listWebhookEndpointsTool,
  replayWebhookDeliveryTool,
  sendWebhookTestEventTool,
  updateWebhookEndpointTool,
} from "./webhook";
export type {
  AgentTool,
  AgentToolRegistry,
  AnyAgentTool,
  ApprovalBefore,
  ApprovalMeta,
  ExtraFlag,
  InferAgentToolInput,
  InferAgentToolOutput,
  SummaryLine,
  SummaryLineRef,
} from "./types";
export {
  type AgentSystemPromptOptions,
  buildAgentSystemPrompt,
  buildMcpServerInstructions,
} from "./prompt";

/**
 * Aggregate registry. Adding a tool here surfaces it on every adapter
 * (MCP + dashboard chat).
 *
 * `satisfies` (not a typed assignment) keeps the literal-keyed object
 * type intact, so `keyof typeof agentTools` is the union of tool names
 * and `(typeof agentTools)[N]["inputSchema"]` carries through to the
 * concrete schema for that specific tool. Consumers can then `z.infer`
 * per tool name without any casts.
 */
export const agentTools = {
  list_status_pages: listStatusPagesTool,
  create_status_page: createStatusPageTool,
  update_status_page: updateStatusPageTool,
  list_page_components: listPageComponentsTool,
  add_page_component: addPageComponentTool,
  update_page_component: updatePageComponentTool,
  create_component_group: createComponentGroupTool,
  update_component_group: updateComponentGroupTool,
  list_status_reports: listStatusReportsTool,
  get_status_report: getStatusReportTool,
  create_status_report: createStatusReportTool,
  add_status_report_update: addStatusReportUpdateTool,
  update_status_report: updateStatusReportTool,
  resolve_status_report: resolveStatusReportTool,
  update_status_report_update: updateStatusReportUpdateTool,
  delete_status_report_update: deleteStatusReportUpdateTool,
  list_incidents: listIncidentsTool,
  get_incident: getIncidentTool,
  declare_incident: declareIncidentTool,
  update_incident: updateIncidentTool,
  resolve_incident: resolveIncidentTool,
  set_incident_status: setIncidentStatusTool,
  add_incident_note: addIncidentNoteTool,
  get_postmortem: getPostmortemTool,
  draft_postmortem: draftPostmortemTool,
  approve_postmortem: approvePostmortemTool,
  list_maintenances: listMaintenancesTool,
  get_maintenance: getMaintenanceTool,
  create_maintenance: createMaintenanceTool,
  update_maintenance: updateMaintenanceTool,
  add_maintenance_update: addMaintenanceUpdateTool,
  update_maintenance_update: updateMaintenanceUpdateTool,
  delete_maintenance_update: deleteMaintenanceUpdateTool,
  list_drafts: listDraftsTool,
  get_draft: getDraftTool,
  update_draft: updateDraftTool,
  discard_draft: discardDraftTool,
  publish_draft: publishDraftTool,
  list_playbooks: listPlaybooksTool,
  get_playbook: getPlaybookTool,
  create_playbook: createPlaybookTool,
  update_playbook: updatePlaybookTool,
  list_monitors: listMonitorsTool,
  create_monitor: createMonitorTool,
  update_monitor: updateMonitorTool,
  get_monitor: getMonitorTool,
  get_monitor_status: getMonitorStatusTool,
  get_monitor_summary: getMonitorSummaryTool,
  list_response_logs: listResponseLogsTool,
  get_response_log: getResponseLogTool,
  list_environment_variables: listEnvironmentVariablesTool,
  create_environment_variable: createEnvironmentVariableTool,
  update_environment_variable: updateEnvironmentVariableTool,
  list_notifications: listNotificationsTool,
  list_event_types: listEventTypesTool,
  list_events: listEventsTool,
  get_event: getEventTool,
  list_webhook_endpoints: listWebhookEndpointsTool,
  create_webhook_endpoint: createWebhookEndpointTool,
  update_webhook_endpoint: updateWebhookEndpointTool,
  delete_webhook_endpoint: deleteWebhookEndpointTool,
  list_webhook_deliveries: listWebhookDeliveriesTool,
  replay_webhook_delivery: replayWebhookDeliveryTool,
  send_webhook_test_event: sendWebhookTestEventTool,
  list_private_locations: listPrivateLocationsTool,
  get_workspace: getWorkspaceTool,
  list_audit_logs: listAuditLogsTool,
  get_audit_log: getAuditLogTool,
  search_docs: searchDocsTool,
  get_doc_page: getDocPageTool,
  search_content: searchContentTool,
  get_content_page: getContentPageTool,
} satisfies Record<string, AnyAgentTool>;

// Multi-flag confirmation UX should be a modal, not 2^N buttons. Fail
// loudly at module load if anything sneaks in past the tuple type.
for (const tool of Object.values(agentTools) as AnyAgentTool[]) {
  const flags = tool.approval?.extraFlags;
  if (flags && flags.length > 1) {
    throw new Error(
      `agent-tools: "${tool.name}" declares ${flags.length} extraFlags; cap is 1.`,
    );
  }
  if (flags?.length && !tool.approval?.applyFlags) {
    throw new Error(
      `agent-tools: "${tool.name}" declares extraFlags but no applyFlags.`,
    );
  }
}

/** Whether a tool is offered in this workspace (feature-gated tools are hidden). */
export function isAgentToolAvailable(
  tool: AnyAgentTool,
  workspace: Pick<Workspace, "id">,
): boolean {
  return !tool.feature || isFeatureEnabled(workspace, tool.feature);
}

/**
 * Iteration view used by adapters that don't care about the literal key.
 * Equivalent to `Object.values(agentTools)`.
 */
export const agentToolList: AnyAgentTool[] = Object.values(agentTools);

/** Literal union of every registered tool's name. */
export type AgentToolName = keyof typeof agentTools;

/** Concrete input type for a given tool name. */
export type AgentToolInput<N extends AgentToolName> = z.infer<
  (typeof agentTools)[N]["inputSchema"]
>;

/** Concrete output type for a given tool name. */
export type AgentToolOutput<N extends AgentToolName> = z.infer<
  (typeof agentTools)[N]["outputSchema"]
>;

// safe because every tool's inputSchema is a z.object; a tool without `shape` yields undefined
function inputFieldSchema(
  tool: AnyAgentTool,
  field: string,
): z.ZodType | undefined {
  return (tool.inputSchema as { shape?: Record<string, z.ZodType> }).shape?.[
    field
  ];
}

export const LoadApprovalBeforeInput = z.object({
  toolName: z.string(),
  /** The pending call's id input fields (integer or slug); the tool's `idField` is one. */
  ids: z.record(z.string(), z.union([z.number().int(), z.string().max(64)])),
});
export type LoadApprovalBeforeInput = z.infer<typeof LoadApprovalBeforeInput>;

/**
 * The "before" side of a write tool's approval card. `null` when the tool
 * has no `loadBefore`, is not offered in this workspace, the id is missing,
 * or the entity is gone — the card then shows the proposed values only, and
 * Apply surfaces the real error.
 */
// oxlint-disable-next-line openstatus/services-verbs-require-scope -- dispatches to the tool's loadBefore, and each one checks its group's read scope first
export async function loadApprovalBefore(args: {
  ctx: ServiceContext;
  input: LoadApprovalBeforeInput;
}): Promise<ApprovalBefore | null> {
  const { ctx } = args;
  const { toolName, ids } = LoadApprovalBeforeInput.parse(args.input);
  const tool = Object.hasOwn(agentTools, toolName)
    ? (agentTools as AgentToolRegistry)[toolName]
    : undefined;
  const loadBefore = tool?.approval?.loadBefore;
  if (!tool || !loadBefore || !isAgentToolAvailable(tool, ctx.workspace)) {
    return null;
  }
  // an id of the wrong type (a slug for an integer id) reads as no snapshot
  const id = inputFieldSchema(tool, loadBefore.idField)?.safeParse(
    ids[loadBefore.idField],
  );
  if (!id?.success || id.data === undefined) return null;
  try {
    return await loadBefore.load({ ctx, id: id.data });
  } catch (err) {
    if (err instanceof NotFoundError || err instanceof ForbiddenError) {
      return null;
    }
    throw err;
  }
}
