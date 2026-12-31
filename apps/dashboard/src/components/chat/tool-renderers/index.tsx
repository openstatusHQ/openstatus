import type {
  AgentToolInput,
  AgentToolName,
  AgentToolOutput,
  ApprovalBefore,
} from "@openstatus/services/agent-tools";
import type { ReactNode } from "react";

import {
  type ChangeRow,
  ChangesTable,
} from "@/components/common/table/changes-table";
import { DetailsTable } from "@/components/common/table/details-table";
import { ResultTable } from "@/components/common/table/result-table";

import { addPageComponentChanges } from "./add-page-component";
import { addStatusReportUpdateChanges } from "./add-status-report-update";
import {
  createComponentGroupChanges,
  updateComponentGroupChanges,
} from "./component-group";
import { createMaintenanceChanges } from "./create-maintenance";
import { createMonitorChanges, formatFirstCheck } from "./create-monitor";
import { createStatusPageChanges } from "./create-status-page";
import { createStatusReportChanges } from "./create-status-report";
import {
  getEventDetails,
  listEventsTable,
  listEventTypesTable,
} from "./events";
import { getAuditLogChanges } from "./get-audit-log";
import { getMaintenanceDetails } from "./get-maintenance";
import { getMonitorDetails } from "./get-monitor";
import { getMonitorStatusTable } from "./get-monitor-status";
import { getMonitorSummaryDetails } from "./get-monitor-summary";
import { getResponseLogDetails } from "./get-response-log";
import { getStatusReportDetails } from "./get-status-report";
import { getWorkspaceDetails } from "./get-workspace";
import {
  declareIncidentChanges,
  getIncidentDetails,
  listIncidentsTable,
  resolveIncidentChanges,
  updateIncidentChanges,
} from "./incidents";
import { listAuditLogsTable } from "./list-audit-logs";
import { listMaintenancesTable } from "./list-maintenances";
import { listMonitorsTable } from "./list-monitors";
import { listNotificationsTable } from "./list-notifications";
import { listPageComponentsTable } from "./list-page-components";
import { listPrivateLocationsTable } from "./list-private-locations";
import { listResponseLogsTable } from "./list-response-logs";
import { listStatusPagesTable } from "./list-status-pages";
import { listStatusReportsTable } from "./list-status-reports";
import {
  addMaintenanceUpdateChanges,
  deleteMaintenanceUpdateChanges,
  updateMaintenanceUpdateChanges,
} from "./maintenance-update";
import { resolveStatusReportChanges } from "./resolve-status-report";
import { searchContentTable } from "./search-content";
import { searchDocsTable } from "./search-docs";
import {
  deleteStatusReportUpdateChanges,
  updateStatusReportUpdateChanges,
} from "./status-report-update";
import { updateMaintenanceChanges } from "./update-maintenance";
import { updateMonitorChanges } from "./update-monitor";
import { updatePageComponentChanges } from "./update-page-component";
import { updatePlaybookChanges } from "./update-playbook";
import { updateStatusPageChanges } from "./update-status-page";
import { updateStatusReportChanges } from "./update-status-report";
import {
  createWebhookEndpointChanges,
  deliveryChanges,
  listWebhookDeliveriesTable,
  listWebhookEndpointsTable,
  updateWebhookEndpointChanges,
} from "./webhooks";

/**
 * Per-tool renderer keyed by `AgentToolName` so each entry's input/output
 * carry the tool's concrete schema — schema drift becomes a type error here.
 * Tools without an entry fall back to the raw JSON disclosure.
 */
export type ToolRenderer<N extends AgentToolName> = {
  /**
   * Rows for the approval card. `before` holds the entity's current values
   * when the tool loads them (see `beforeIdField`); the rows then show
   * old → new and drop the id, which the card header names instead.
   */
  renderDraft?: (
    input: AgentToolInput<N>,
    before?: ApprovalBefore,
  ) => ChangeRow[];
  /**
   * Mirrors the server tool's `approval.loadBefore.idField`: the approval
   * card fetches the current values by this id before it renders the draft.
   */
  beforeIdField?: keyof AgentToolInput<N> & string;
  renderResult?: (params: {
    input: AgentToolInput<N>;
    output: AgentToolOutput<N>;
  }) => ReactNode;
  summary?: (output: AgentToolOutput<N>) => string | undefined;
};

/**
 * Required map (no `?`) so adding a tool to `agentTools` without a
 * renderer entry is a TS error here. Tools that don't need a custom
 * renderer can opt in with `{}` — explicit, not silent.
 */
export type ToolRendererRegistry = {
  [N in AgentToolName]: ToolRenderer<N>;
};

/**
 * A draftable tool's output once the change is live. Its fields are optional
 * in the schema because a call stored as a draft returns none of them; that
 * case never reaches a renderer here (`ChatDraftCard` takes it).
 */
type Published<T> = Required<Omit<T, "state" | "draft">>;

// safe because a renderer only gets a `state: "published"` output, and the
// tool sets every one of its fields then; `ChatDraftCard` takes the drafts.
function published<T extends { state: string }>(output: T): Published<T> {
  return output as unknown as Published<T>;
}

/** `draft #12` for a call stored as a draft, else the tool's own summary. */
function draftOr<T extends { state: string; draft?: { id: number } }>(
  output: T,
  summary: (output: Published<T>) => string,
): string {
  return output.state === "draft" && output.draft
    ? `draft #${output.draft.id}`
    : summary(published(output));
}

// The value stays off the card: it is a secret the user already typed.
function environmentVariableChanges(key: string): ChangeRow[] {
  return [
    { field: "key", after: key },
    { field: "value", after: "(hidden)" },
  ];
}

export const toolRenderers: ToolRendererRegistry = {
  // ── Read tools ───────────────────────────────────────────────
  list_status_pages: {
    renderResult: ({ output }) => (
      <ResultTable {...listStatusPagesTable(output)} />
    ),
    summary: (o) => itemsCountSummary(o.items),
  },
  list_page_components: {
    renderResult: ({ output }) => (
      <ResultTable {...listPageComponentsTable(output)} />
    ),
    summary: (o) => itemsCountSummary(o.items),
  },
  list_status_reports: {
    renderResult: ({ output }) => (
      <ResultTable {...listStatusReportsTable(output)} />
    ),
    summary: (o) => itemsCountSummary(o.items),
  },
  get_status_report: {
    renderResult: ({ output }) => (
      <DetailsTable {...getStatusReportDetails(output)} />
    ),
    summary: (o) =>
      `${o.status} · ${o.updates.length} update${o.updates.length === 1 ? "" : "s"}`,
  },
  list_maintenances: {
    renderResult: ({ output }) => (
      <ResultTable {...listMaintenancesTable(output)} />
    ),
    summary: (o) => itemsCountSummary(o.items),
  },
  get_maintenance: {
    renderResult: ({ output }) => (
      <DetailsTable {...getMaintenanceDetails(output)} />
    ),
    summary: (o) =>
      `${o.updates.length} update${o.updates.length === 1 ? "" : "s"}`,
  },

  // ── Destructive tools ────────────────────────────────────────
  create_status_page: {
    renderDraft: (input) => createStatusPageChanges(input),
    renderResult: ({ input, output }) => (
      <ChangesTable changes={createStatusPageChanges(input, output)} />
    ),
    summary: (o) => `${o.slug}.openstatus.dev`,
  },
  update_status_page: {
    renderDraft: (input, before) =>
      updateStatusPageChanges(input, undefined, before),
    beforeIdField: "pageId",
    renderResult: ({ input, output }) => (
      <ChangesTable changes={updateStatusPageChanges(input, output)} />
    ),
    summary: (o) => `${o.slug}.openstatus.dev`,
  },
  add_page_component: {
    renderDraft: (input) => addPageComponentChanges(input),
    renderResult: ({ input, output }) => (
      <ChangesTable changes={addPageComponentChanges(input, output)} />
    ),
    summary: (o) => `component #${o.id}`,
  },
  update_page_component: {
    renderDraft: (input, before) =>
      updatePageComponentChanges(input, undefined, before),
    beforeIdField: "componentId",
    renderResult: ({ input, output }) => (
      <ChangesTable changes={updatePageComponentChanges(input, output)} />
    ),
    summary: (o) => `component #${o.id}`,
  },
  create_component_group: {
    renderDraft: (input) => createComponentGroupChanges(input),
    renderResult: ({ input, output }) => (
      <ChangesTable changes={createComponentGroupChanges(input, output)} />
    ),
    summary: (o) => `group #${o.id}`,
  },
  update_component_group: {
    renderDraft: (input, before) => updateComponentGroupChanges(input, before),
    beforeIdField: "groupId",
    renderResult: ({ input }) => (
      <ChangesTable changes={updateComponentGroupChanges(input)} />
    ),
    summary: (o) => `group #${o.id}`,
  },
  create_monitor: {
    renderDraft: (input) => createMonitorChanges(input),
    renderResult: ({ input, output }) => (
      <ChangesTable changes={createMonitorChanges(input, output)} />
    ),
    summary: (o) =>
      `ID ${o.monitor.id}${o.firstCheck ? ` · ${formatFirstCheck(o.firstCheck)}` : ""}`,
  },
  update_monitor: {
    renderDraft: (input, before) =>
      updateMonitorChanges(input, undefined, before),
    beforeIdField: "monitorId",
    renderResult: ({ input, output }) => (
      <ChangesTable changes={updateMonitorChanges(input, output)} />
    ),
    summary: (o) => `ID ${o.id}${o.active ? "" : " · paused"}`,
  },
  create_status_report: {
    renderDraft: (input) => createStatusReportChanges(input),
    renderResult: ({ input, output }) => (
      <ChangesTable
        changes={createStatusReportChanges(input, {
          id: published(output).statusReport.id,
          notified: output.notified,
          createdAt: published(output).statusReport.createdAt,
        })}
      />
    ),
    summary: (o) => draftOr(o, (p) => `ID ${p.statusReport.id}`),
  },
  add_status_report_update: {
    renderDraft: (input) => addStatusReportUpdateChanges(input),
    renderResult: ({ input, output }) => (
      <ChangesTable
        changes={addStatusReportUpdateChanges(input, {
          statusReportUpdateId: published(output).statusReportUpdateId,
          notified: output.notified,
        })}
      />
    ),
    summary: (o) => draftOr(o, (p) => `update #${p.statusReportUpdateId}`),
  },
  update_status_report: {
    renderDraft: (input, before) => updateStatusReportChanges(input, before),
    beforeIdField: "statusReportId",
    renderResult: ({ input }) => (
      <ChangesTable changes={updateStatusReportChanges(input)} />
    ),
    summary: (o) => draftOr(o, (p) => `ID ${p.id}`),
  },
  resolve_status_report: {
    renderDraft: (input) => resolveStatusReportChanges(input),
    renderResult: ({ input, output }) => (
      <ChangesTable
        changes={resolveStatusReportChanges(input, {
          statusReportUpdateId: published(output).statusReportUpdateId,
          notified: output.notified,
        })}
      />
    ),
    summary: (o) =>
      draftOr(o, (p) => `resolved · update #${p.statusReportUpdateId}`),
  },
  update_status_report_update: {
    renderDraft: (input, before) =>
      updateStatusReportUpdateChanges(input, before),
    beforeIdField: "id",
    renderResult: ({ input }) => (
      <ChangesTable changes={updateStatusReportUpdateChanges(input)} />
    ),
    summary: (o) => `update #${o.id}`,
  },
  delete_status_report_update: {
    renderDraft: (input) => deleteStatusReportUpdateChanges(input),
    renderResult: ({ input }) => (
      <ChangesTable changes={deleteStatusReportUpdateChanges(input)} />
    ),
    summary: (o) => `deleted #${o.id}`,
  },
  create_maintenance: {
    renderDraft: (input) => createMaintenanceChanges(input),
    renderResult: ({ input, output }) => (
      <ChangesTable
        changes={createMaintenanceChanges(input, {
          id: published(output).id,
          notified: output.notified,
        })}
      />
    ),
    summary: (o) => draftOr(o, (p) => `ID ${p.id}`),
  },
  update_maintenance: {
    renderDraft: (input, before) => updateMaintenanceChanges(input, before),
    beforeIdField: "maintenanceId",
    renderResult: ({ input }) => (
      <ChangesTable changes={updateMaintenanceChanges(input)} />
    ),
    summary: (o) => draftOr(o, (p) => `ID ${p.id}`),
  },
  add_maintenance_update: {
    renderDraft: (input) => addMaintenanceUpdateChanges(input),
    renderResult: ({ input, output }) => (
      <ChangesTable
        changes={addMaintenanceUpdateChanges(input, {
          id: published(output).id,
          notified: output.notified ?? false,
        })}
      />
    ),
    summary: (o) => draftOr(o, (p) => `update #${p.id}`),
  },
  // ── Drafts ───────────────────────────────────────────────────
  list_drafts: {
    summary: (o) => itemsCountSummary(o.items),
  },
  get_draft: {
    summary: (o) => `${o.title} · ${o.status}`,
  },
  update_draft: {
    summary: (o) => `draft #${o.id} saved`,
  },
  discard_draft: {
    renderDraft: (input) => [{ field: "draftId", after: input.draftId }],
    summary: (o) => `draft #${o.id} discarded`,
  },
  // never offered in a chat turn (the draft card publishes); a stored
  // session from another surface could still hold one
  publish_draft: {
    summary: (o) => `draft #${o.draft.id} published`,
  },
  update_maintenance_update: {
    renderDraft: (input, before) =>
      updateMaintenanceUpdateChanges(input, before),
    beforeIdField: "id",
    renderResult: ({ input }) => (
      <ChangesTable changes={updateMaintenanceUpdateChanges(input)} />
    ),
    summary: (o) => `update #${o.id}`,
  },
  delete_maintenance_update: {
    renderDraft: (input) => deleteMaintenanceUpdateChanges(input),
    renderResult: ({ input }) => (
      <ChangesTable changes={deleteMaintenanceUpdateChanges(input)} />
    ),
    summary: (o) => `deleted #${o.id}`,
  },
  list_incidents: {
    renderResult: ({ output }) => (
      <ResultTable {...listIncidentsTable(output)} />
    ),
    summary: (o) => itemsCountSummary(o.items),
  },
  get_incident: {
    renderResult: ({ output }) => (
      <DetailsTable {...getIncidentDetails(output)} />
    ),
    summary: (o) => `${o.severity} · ${o.status}`,
  },
  declare_incident: {
    renderDraft: (input) => declareIncidentChanges(input),
    renderResult: ({ input, output }) => (
      <ChangesTable changes={declareIncidentChanges(input, output)} />
    ),
    summary: (o) => `ID ${o.id}`,
  },
  update_incident: {
    renderDraft: (input, before) => updateIncidentChanges(input, before),
    beforeIdField: "id",
    renderResult: ({ input }) => (
      <ChangesTable changes={updateIncidentChanges(input)} />
    ),
    summary: (o) => `ID ${o.id}`,
  },
  resolve_incident: {
    renderDraft: (input) => resolveIncidentChanges(input),
    renderResult: ({ input }) => (
      <ChangesTable changes={resolveIncidentChanges(input)} />
    ),
    summary: (o) => `resolved · ID ${o.id}`,
  },
  set_incident_status: {
    renderDraft: (input) => [
      { field: "incidentId", after: input.id },
      { field: "status", after: input.status },
      ...(input.note ? [{ field: "note", after: input.note }] : []),
    ],
    summary: (o) => `${o.status} · ID ${o.id}`,
  },
  get_postmortem: {
    summary: (o) =>
      o.exists ? `${o.status} · drafted by ${o.draftedBy}` : "no postmortem",
  },
  draft_postmortem: {
    renderDraft: (input) => [
      { field: "incidentId", after: input.id },
      { field: "content", after: input.content },
    ],
    summary: (o) => `${o.status} · incident ${o.incidentId}`,
  },
  approve_postmortem: {
    renderDraft: (input) => [
      { field: "incidentId", after: input.id },
      { field: "close", after: input.close },
    ],
    summary: (o) => `${o.status} · incident ${o.incidentId}`,
  },
  add_incident_note: {
    summary: (o) => `note added to incident ${o.incidentId}`,
  },
  list_monitors: {
    renderResult: ({ output }) => (
      <ResultTable {...listMonitorsTable(output)} />
    ),
    summary: (o) => itemsCountSummary(o.items),
  },
  list_notifications: {
    renderResult: ({ output }) => (
      <ResultTable {...listNotificationsTable(output)} />
    ),
    summary: (o) => itemsCountSummary(o.items),
  },
  list_environment_variables: {
    summary: (o) => itemsCountSummary(o.items),
  },
  create_environment_variable: {
    renderDraft: (input) => environmentVariableChanges(input.key),
    renderResult: ({ input }) => (
      <ChangesTable changes={environmentVariableChanges(input.key)} />
    ),
    summary: (o) => `created ${o.key}`,
  },
  update_environment_variable: {
    renderDraft: (input) => environmentVariableChanges(input.key),
    renderResult: ({ input }) => (
      <ChangesTable changes={environmentVariableChanges(input.key)} />
    ),
    summary: (o) => `updated ${o.key}`,
  },
  list_private_locations: {
    renderResult: ({ output }) => (
      <ResultTable {...listPrivateLocationsTable(output)} />
    ),
    summary: (o) => itemsCountSummary(o.items),
  },
  list_response_logs: {
    renderResult: ({ output }) => (
      <ResultTable {...listResponseLogsTable(output)} />
    ),
    summary: (o) =>
      `${o.logs.length} log${o.logs.length === 1 ? "" : "s"}${o.hasMore ? " (more available)" : ""}`,
  },
  get_monitor: {
    renderResult: ({ input, output }) => (
      <DetailsTable {...getMonitorDetails(input, output)} />
    ),
    summary: (o) => `ID ${o.id}`,
  },
  get_monitor_status: {
    renderResult: ({ output }) => (
      <ResultTable {...getMonitorStatusTable(output)} />
    ),
    summary: (o) =>
      `${o.regions.length} region${o.regions.length === 1 ? "" : "s"}`,
  },
  get_monitor_summary: {
    renderResult: ({ input, output }) => (
      <DetailsTable {...getMonitorSummaryDetails(input, output)} />
    ),
    summary: (o) =>
      `${o.totalSuccessful + o.totalDegraded + o.totalFailed} checks · p95 ${o.p95}ms`,
  },
  get_response_log: {
    renderResult: ({ input, output }) => (
      <DetailsTable {...getResponseLogDetails(input, output)} />
    ),
    summary: (o) => (o.id ? `log ${o.id}` : undefined),
  },
  get_workspace: {
    renderResult: ({ output }) => (
      <DetailsTable {...getWorkspaceDetails(output)} />
    ),
    summary: (o) => `${o.slug} · ${o.plan}`,
  },
  list_audit_logs: {
    renderResult: ({ output }) => (
      <ResultTable {...listAuditLogsTable(output)} />
    ),
    summary: (o) => itemsCountSummary(o.items),
  },
  get_audit_log: {
    renderResult: ({ output }) => (
      <ChangesTable changes={getAuditLogChanges(output)} />
    ),
    summary: (o) => `${o.action} · #${o.id}`,
  },
  list_playbooks: {
    summary: (o) => itemsCountSummary(o.playbooks),
  },
  get_playbook: {
    summary: (o) => `read ${o.slug}`,
  },
  create_playbook: {
    renderDraft: (input) => [
      { field: "slug", after: input.slug },
      { field: "title", after: input.title },
      { field: "description", after: input.description },
      { field: "content", after: input.content },
      ...Object.entries(input.variables ?? {}).map(([name, value]) => ({
        field: name,
        after: value,
      })),
    ],
    summary: (o) => `created ${o.slug}`,
  },
  update_playbook: {
    beforeIdField: "slug",
    renderDraft: updatePlaybookChanges,
    summary: (o) => `updated ${o.slug}`,
  },
  list_event_types: {
    renderResult: ({ output }) => (
      <ResultTable {...listEventTypesTable(output)} />
    ),
    summary: (o) => itemsCountSummary(o.items),
  },
  list_events: {
    renderResult: ({ output }) => <ResultTable {...listEventsTable(output)} />,
    summary: (o) =>
      `${itemsCountSummary(o.items)}${hasMorePages(o) ? " (more available)" : ""}`,
  },
  get_event: {
    renderResult: ({ output }) => <DetailsTable {...getEventDetails(output)} />,
    summary: (o) => `${o.type} · #${o.id}`,
  },
  list_webhook_endpoints: {
    renderResult: ({ output }) => (
      <ResultTable {...listWebhookEndpointsTable(output)} />
    ),
    summary: (o) => itemsCountSummary(o.items),
  },
  list_webhook_deliveries: {
    renderResult: ({ output }) => (
      <ResultTable {...listWebhookDeliveriesTable(output)} />
    ),
    summary: (o) =>
      `${itemsCountSummary(o.items)}${hasMorePages(o) ? " (more available)" : ""}`,
  },
  create_webhook_endpoint: {
    renderDraft: (input) => createWebhookEndpointChanges(input),
    renderResult: ({ input, output }) => (
      <ChangesTable changes={createWebhookEndpointChanges(input, output)} />
    ),
    summary: (o) => `${o.host} · ID ${o.id}`,
  },
  update_webhook_endpoint: {
    renderDraft: (input) => updateWebhookEndpointChanges(input),
    renderResult: ({ input }) => (
      <ChangesTable changes={updateWebhookEndpointChanges(input)} />
    ),
    summary: (o) => `${o.host} · ${o.status}`,
  },
  delete_webhook_endpoint: {
    renderDraft: (input) => [{ field: "endpointId", after: input.endpointId }],
    summary: (o) => `deleted #${o.id}`,
  },
  replay_webhook_delivery: {
    renderDraft: (input) => deliveryChanges("deliveryId", input.deliveryId),
    renderResult: ({ input, output }) => (
      <ChangesTable
        changes={deliveryChanges("deliveryId", input.deliveryId, output)}
      />
    ),
    summary: (o) => `delivery #${o.id} · ${o.status}`,
  },
  send_webhook_test_event: {
    renderDraft: (input) => deliveryChanges("endpointId", input.endpointId),
    renderResult: ({ input, output }) => (
      <ChangesTable
        changes={deliveryChanges("endpointId", input.endpointId, output)}
      />
    ),
    summary: (o) => `delivery #${o.id} · ${o.status}`,
  },
  search_docs: {
    renderResult: ({ output }) => <ResultTable {...searchDocsTable(output)} />,
    summary: (o) => (o.error ? o.error : itemsCountSummary(o.results)),
  },
  // No renderResult — a full markdown page in the transcript is noise; the
  // summary line plus the model's cited answer is the UX.
  get_doc_page: {
    summary: (o) =>
      o.error ? o.error : `read ${o.url}${o.truncated ? " (truncated)" : ""}`,
  },
  search_content: {
    renderResult: ({ output }) => (
      <ResultTable {...searchContentTable(output)} />
    ),
    summary: (o) => (o.error ? o.error : itemsCountSummary(o.results)),
  },
  get_content_page: {
    summary: (o) =>
      o.error ? o.error : `read ${o.url}${o.truncated ? " (truncated)" : ""}`,
  },
};

/** Saved chats hold results from before these tools paged by number. */
function hasMorePages(output: {
  pagination?: { page: number; totalPages: number };
  nextCursor?: number | null;
}): boolean {
  if (output.pagination) {
    return output.pagination.page < output.pagination.totalPages;
  }
  return output.nextCursor != null;
}

function itemsCountSummary(items: unknown[] | undefined): string | undefined {
  if (!items) return undefined;
  return `${items.length} result${items.length === 1 ? "" : "s"}`;
}

// String-keyed dispatch — these helpers own the `as never` cast that
// bridges runtime `string` to the registry's per-tool literal types.
// Safe because the registry is authored against the same `AgentToolName`
// union the server emits.

// Dedup so streaming doesn't re-warn for the same unknown tool on every render.
const warnedToolNames = new Set<string>();

function findRenderer(toolName: string) {
  const renderer = toolRenderers[toolName as AgentToolName];
  if (!renderer && !warnedToolNames.has(toolName)) {
    warnedToolNames.add(toolName);
    console.warn(
      `chat: no renderer for tool "${toolName}" — falling back to raw JSON. Add an entry to toolRenderers.`,
    );
  }
  return renderer;
}

export function renderToolDraft(
  toolName: string,
  input: unknown,
  before?: ApprovalBefore,
): ChangeRow[] | undefined {
  return findRenderer(toolName)?.renderDraft?.(input as never, before);
}

export function toolBeforeIdField(toolName: string): string | undefined {
  return toolRenderers[toolName as AgentToolName]?.beforeIdField;
}

export function renderToolResult(
  toolName: string,
  input: unknown,
  output: unknown,
): ReactNode | undefined {
  if (output === undefined) return undefined;
  return findRenderer(toolName)?.renderResult?.({
    input: input as never,
    output: output as never,
  });
}

export function summarizeToolOutput(
  toolName: string,
  output: unknown,
): string | undefined {
  if (output === undefined) return undefined;
  return findRenderer(toolName)?.summary?.(output as never);
}
