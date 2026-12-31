import { Events, setupAnalytics } from "@openstatus/analytics";
import type { ServiceContext } from "@openstatus/services";

/**
 * A successful write tool fires the event the dashboard and RPC surfaces fire
 * for the same service verb, so each event can be split by source.
 * `pnpm check:agent-tools` wants every write tool here or in
 * `MCP_UNTRACKED_TOOLS`.
 */
export const TOOL_EVENTS: Record<string, (typeof Events)[keyof typeof Events]> =
  {
    create_monitor: Events.CreateMonitor,
    update_monitor: Events.UpdateMonitor,
    create_environment_variable: Events.CreateEnvironmentVariable,
    update_environment_variable: Events.UpdateEnvironmentVariable,
    create_status_page: Events.CreatePage,
    update_status_page: Events.UpdatePage,
    add_page_component: Events.CreatePageComponent,
    update_page_component: Events.UpdatePageComponent,
    create_component_group: Events.CreatePageComponentGroup,
    update_component_group: Events.UpdatePageComponentGroup,
    create_status_report: Events.CreateReport,
    update_status_report: Events.UpdateReport,
    add_status_report_update: Events.CreateReportUpdate,
    resolve_status_report: Events.CreateReportUpdate,
    update_status_report_update: Events.UpdateReportUpdate,
    delete_status_report_update: Events.DeleteReportUpdate,
    create_maintenance: Events.CreateMaintenance,
    update_maintenance: Events.UpdateMaintenance,
    add_maintenance_update: Events.CreateMaintenanceUpdate,
    update_maintenance_update: Events.UpdateMaintenanceUpdate,
    delete_maintenance_update: Events.DeleteMaintenanceUpdate,
    declare_incident: Events.DeclareManagedIncident,
    update_incident: Events.UpdateManagedIncident,
    set_incident_status: Events.ChangeManagedIncidentStatus,
    // sets the status to resolved; closing is a separate verb with no tool
    resolve_incident: Events.ChangeManagedIncidentStatus,
    add_incident_note: Events.AddManagedIncidentNote,
    draft_postmortem: Events.DraftManagedPostmortem,
    approve_postmortem: Events.ApproveManagedPostmortem,
    update_draft: Events.UpdateDraft,
    discard_draft: Events.DiscardDraft,
    publish_draft: Events.PublishDraft,
    create_playbook: Events.CreatePlaybook,
    update_playbook: Events.UpdatePlaybook,
    create_webhook_endpoint: Events.CreateWebhookEndpoint,
    update_webhook_endpoint: Events.UpdateWebhookEndpoint,
    delete_webhook_endpoint: Events.DeleteWebhookEndpoint,
    send_webhook_test_event: Events.SendWebhookTestEvent,
    replay_webhook_delivery: Events.ReplayWebhookDelivery,
    submit_feedback: Events.SubmitFeedback,
  };

/** Write tools that send no event. Listed so the gap is a decision. */
export const MCP_UNTRACKED_TOOLS = new Set<string>([
  // reads: a draft is unpublished text, so they need the draft scope
  "list_drafts",
  "get_draft",
]);

/** Fire-and-forget: a successful mapped MCP write is counted like a dashboard one, with `source: "mcp"`. */
export function trackToolSuccess(ctx: ServiceContext, toolName: string): void {
  const event = TOOL_EVENTS[toolName];
  if (!event) return;
  const { workspace } = ctx;
  setupAnalytics({
    userId: `api_${workspace.id}`,
    workspaceId: `${workspace.id}`,
    workspaceName: workspace.name || workspace.slug,
    plan: workspace.plan,
    source: "mcp",
    profileProperties: { kind: "api" },
  })
    .then((analytics) => analytics.track({ ...event, tool: toolName }))
    .catch(() => {});
}
