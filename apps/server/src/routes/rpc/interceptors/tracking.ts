import { isMessage, type Message } from "@bufbuild/protobuf";
import type { Interceptor } from "@connectrpc/connect";
import { getLogger } from "@logtape/logtape";
import {
  type EventProps,
  Events,
  parseInputToProps,
  setupAnalytics,
} from "@openstatus/analytics";
import {
  DeclareIncidentRequestSchema,
  IncidentSeverity,
  IncidentStatus,
  SetIncidentStatusRequestSchema,
} from "@openstatus/proto/incident/v1";

import { apiAnalyticsIdentity } from "../../../libs/analytics-identity";
import { apiRequestSampleRate } from "../../../libs/api-request-sampling";
import { parseCliHeaders, trackCliCommand } from "../../../libs/cli-telemetry";
import { RPC_CONTEXT_KEY } from "./auth";

const logger = getLogger("api-server");

type RpcEventMapping = {
  event: EventProps;
  eventProps?: string[];
  normalizeInput?: (message: unknown) => Record<string, unknown>;
  props?: (message: Message) => Record<string, string>;
};

function incidentProps(message: Message): Record<string, string> {
  if (isMessage(message, DeclareIncidentRequestSchema)) {
    return {
      source: "api",
      severity: IncidentSeverity[message.severity].toLowerCase(),
    };
  }
  if (isMessage(message, SetIncidentStatusRequestSchema)) {
    return {
      source: "api",
      status: IncidentStatus[message.status].toLowerCase(),
    };
  }
  return { source: "api" };
}

// Which paid-for monitor features a create or update request sets, so their
// adoption through the API (Terraform, CLI) is countable. Private locations
// are not here: `private_location_ids` is read-only on the monitor messages.
const MONITOR_FEATURE_PROPS = ["otel"];

function monitorFeatures(monitor: Record<string, unknown>) {
  const otel = monitor.openTelemetry as { endpoint?: unknown } | undefined;
  return { otel: Boolean(otel?.endpoint) };
}

function nestedMonitor(message: unknown) {
  if (typeof message !== "object" || message === null) return undefined;
  return (message as { monitor?: Record<string, unknown> | undefined }).monitor;
}

// Create*Monitor requests nest the config under `monitor`, so top-level
// extraction yields nothing; ICMP and gRPC name their target `uri` and none of
// them carries jobType on the wire.
function monitorCreateInput(jobType: string) {
  return (message: unknown): Record<string, unknown> => {
    const monitor = nestedMonitor(message);
    if (!monitor) return {};
    return {
      ...monitor,
      ...monitorFeatures(monitor),
      url: monitor.uri ?? monitor.url,
      jobType,
    };
  };
}

function monitorUpdateInput(message: unknown): Record<string, unknown> {
  const monitor = nestedMonitor(message);
  return monitor ? monitorFeatures(monitor) : {};
}

/**
 * Mapping from "ServiceTypeName/MethodName" to OpenPanel event + optional props.
 * Keys use PascalCase method names matching DescMethod.name (the proto source name).
 * Matches the same Events used by v1 REST trackMiddleware for parity.
 */
export const RPC_EVENT_MAP: Record<string, RpcEventMapping> = {
  // MonitorService
  "openstatus.monitor.v1.MonitorService/CreateHTTPMonitor": {
    event: Events.CreateMonitor,
    eventProps: ["url", "jobType", ...MONITOR_FEATURE_PROPS],
    normalizeInput: monitorCreateInput("http"),
  },
  "openstatus.monitor.v1.MonitorService/CreateTCPMonitor": {
    event: Events.CreateMonitor,
    eventProps: ["url", "jobType", ...MONITOR_FEATURE_PROPS],
    normalizeInput: monitorCreateInput("tcp"),
  },
  "openstatus.monitor.v1.MonitorService/CreateDNSMonitor": {
    event: Events.CreateMonitor,
    eventProps: ["url", "jobType", ...MONITOR_FEATURE_PROPS],
    normalizeInput: monitorCreateInput("dns"),
  },
  "openstatus.monitor.v1.MonitorService/CreateICMPMonitor": {
    event: Events.CreateMonitor,
    eventProps: ["url", "jobType", ...MONITOR_FEATURE_PROPS],
    normalizeInput: monitorCreateInput("icmp"),
  },
  "openstatus.monitor.v1.MonitorService/CreateGRPCMonitor": {
    event: Events.CreateMonitor,
    eventProps: ["url", "jobType", ...MONITOR_FEATURE_PROPS],
    normalizeInput: monitorCreateInput("grpc"),
  },
  "openstatus.monitor.v1.MonitorService/CreateHeartbeatMonitor": {
    event: Events.CreateMonitor,
    eventProps: ["jobType", ...MONITOR_FEATURE_PROPS],
    normalizeInput: monitorCreateInput("heartbeat"),
  },
  "openstatus.monitor.v1.MonitorService/UpdateHTTPMonitor": {
    event: Events.UpdateMonitor,
    eventProps: MONITOR_FEATURE_PROPS,
    normalizeInput: monitorUpdateInput,
  },
  "openstatus.monitor.v1.MonitorService/UpdateTCPMonitor": {
    event: Events.UpdateMonitor,
    eventProps: MONITOR_FEATURE_PROPS,
    normalizeInput: monitorUpdateInput,
  },
  "openstatus.monitor.v1.MonitorService/UpdateDNSMonitor": {
    event: Events.UpdateMonitor,
    eventProps: MONITOR_FEATURE_PROPS,
    normalizeInput: monitorUpdateInput,
  },
  "openstatus.monitor.v1.MonitorService/UpdateICMPMonitor": {
    event: Events.UpdateMonitor,
    eventProps: MONITOR_FEATURE_PROPS,
    normalizeInput: monitorUpdateInput,
  },
  "openstatus.monitor.v1.MonitorService/UpdateGRPCMonitor": {
    event: Events.UpdateMonitor,
    eventProps: MONITOR_FEATURE_PROPS,
    normalizeInput: monitorUpdateInput,
  },
  "openstatus.monitor.v1.MonitorService/UpdateHeartbeatMonitor": {
    event: Events.UpdateMonitor,
    eventProps: MONITOR_FEATURE_PROPS,
    normalizeInput: monitorUpdateInput,
  },
  "openstatus.monitor.v1.MonitorService/RegenerateHeartbeatToken": {
    event: Events.UpdateMonitor,
  },
  "openstatus.monitor.v1.MonitorService/DeleteMonitor": {
    event: Events.DeleteMonitor,
  },

  // StatusReportService
  "openstatus.status_report.v1.StatusReportService/CreateStatusReport": {
    event: Events.CreateReport,
  },
  "openstatus.status_report.v1.StatusReportService/UpdateStatusReport": {
    event: Events.UpdateReport,
  },
  "openstatus.status_report.v1.StatusReportService/DeleteStatusReport": {
    event: Events.DeleteReport,
  },
  "openstatus.status_report.v1.StatusReportService/AddStatusReportUpdate": {
    event: Events.CreateReportUpdate,
  },
  "openstatus.status_report.v1.StatusReportService/UpdateStatusReportUpdate": {
    event: Events.UpdateReportUpdate,
  },
  "openstatus.status_report.v1.StatusReportService/DeleteStatusReportUpdate": {
    event: Events.DeleteReportUpdate,
  },

  // StatusPageService
  "openstatus.status_page.v1.StatusPageService/CreateStatusPage": {
    event: Events.CreatePage,
    eventProps: ["slug"],
  },
  "openstatus.status_page.v1.StatusPageService/UpdateStatusPage": {
    event: Events.UpdatePage,
  },
  "openstatus.status_page.v1.StatusPageService/DeleteStatusPage": {
    event: Events.DeletePage,
  },
  "openstatus.status_page.v1.StatusPageService/SubscribeToPage": {
    event: Events.SubscribePage,
  },
  "openstatus.status_page.v1.StatusPageService/CreatePageSubscription": {
    event: Events.SubscribePage,
  },
  "openstatus.status_page.v1.StatusPageService/AddMonitorComponent": {
    event: Events.CreatePageComponent,
  },
  "openstatus.status_page.v1.StatusPageService/AddStaticComponent": {
    event: Events.CreatePageComponent,
  },
  "openstatus.status_page.v1.StatusPageService/UpdateComponent": {
    event: Events.UpdatePageComponent,
  },
  "openstatus.status_page.v1.StatusPageService/RemoveComponent": {
    event: Events.DeletePageComponent,
  },
  "openstatus.status_page.v1.StatusPageService/CreateComponentGroup": {
    event: Events.CreatePageComponentGroup,
  },
  "openstatus.status_page.v1.StatusPageService/UpdateComponentGroup": {
    event: Events.UpdatePageComponentGroup,
  },
  "openstatus.status_page.v1.StatusPageService/DeleteComponentGroup": {
    event: Events.DeletePageComponentGroup,
  },

  // MaintenanceService
  "openstatus.maintenance.v1.MaintenanceService/CreateMaintenance": {
    event: Events.CreateMaintenance,
  },
  "openstatus.maintenance.v1.MaintenanceService/UpdateMaintenance": {
    event: Events.UpdateMaintenance,
  },
  "openstatus.maintenance.v1.MaintenanceService/DeleteMaintenance": {
    event: Events.DeleteMaintenance,
  },
  "openstatus.maintenance.v1.MaintenanceService/AddMaintenanceUpdate": {
    event: Events.CreateMaintenanceUpdate,
  },
  "openstatus.maintenance.v1.MaintenanceService/UpdateMaintenanceUpdate": {
    event: Events.UpdateMaintenanceUpdate,
  },
  "openstatus.maintenance.v1.MaintenanceService/DeleteMaintenanceUpdate": {
    event: Events.DeleteMaintenanceUpdate,
  },

  // EnvironmentVariableService
  "openstatus.environment_variable.v1.EnvironmentVariableService/CreateEnvironmentVariable":
    { event: Events.CreateEnvironmentVariable },
  "openstatus.environment_variable.v1.EnvironmentVariableService/UpdateEnvironmentVariable":
    { event: Events.UpdateEnvironmentVariable },
  "openstatus.environment_variable.v1.EnvironmentVariableService/DeleteEnvironmentVariable":
    { event: Events.DeleteEnvironmentVariable },

  // DraftService
  "openstatus.draft.v1.DraftService/UpdateDraft": {
    event: Events.UpdateDraft,
  },
  "openstatus.draft.v1.DraftService/DiscardDraft": {
    event: Events.DiscardDraft,
  },
  "openstatus.draft.v1.DraftService/PublishDraft": {
    event: Events.PublishDraft,
  },

  // PlaybookService
  "openstatus.playbook.v1.PlaybookService/CreatePlaybook": {
    event: Events.CreatePlaybook,
  },
  "openstatus.playbook.v1.PlaybookService/UpdatePlaybook": {
    event: Events.UpdatePlaybook,
  },
  "openstatus.playbook.v1.PlaybookService/DeletePlaybook": {
    event: Events.DeletePlaybook,
  },

  // NotificationService
  "openstatus.notification.v1.NotificationService/CreateNotification": {
    event: Events.CreateNotification,
    eventProps: ["provider"],
  },
  "openstatus.notification.v1.NotificationService/UpdateNotification": {
    event: Events.UpdateNotification,
  },
  "openstatus.notification.v1.NotificationService/DeleteNotification": {
    event: Events.DeleteNotification,
  },
  "openstatus.notification.v1.NotificationService/SendTestNotification": {
    event: Events.TestNotification,
  },

  // WebhookService
  "openstatus.webhook.v1.WebhookService/CreateWebhookEndpoint": {
    event: Events.CreateWebhookEndpoint,
  },
  "openstatus.webhook.v1.WebhookService/UpdateWebhookEndpoint": {
    event: Events.UpdateWebhookEndpoint,
  },
  "openstatus.webhook.v1.WebhookService/DeleteWebhookEndpoint": {
    event: Events.DeleteWebhookEndpoint,
  },
  "openstatus.webhook.v1.WebhookService/RotateWebhookEndpointSecret": {
    event: Events.RotateWebhookEndpointSecret,
  },
  "openstatus.webhook.v1.WebhookService/SendWebhookTestEvent": {
    event: Events.SendWebhookTestEvent,
  },
  "openstatus.webhook.v1.WebhookService/ReplayWebhookDelivery": {
    event: Events.ReplayWebhookDelivery,
  },

  // PrivateLocationService
  "openstatus.private_location.v1.PrivateLocationService/CreatePrivateLocation":
    {
      event: Events.CreatePrivateLocation,
    },
  "openstatus.private_location.v1.PrivateLocationService/UpdatePrivateLocation":
    {
      event: Events.UpdatePrivateLocation,
    },
  "openstatus.private_location.v1.PrivateLocationService/DeletePrivateLocation":
    {
      event: Events.DeletePrivateLocation,
    },

  // IncidentService
  "openstatus.incident.v1.IncidentService/DeclareIncident": {
    event: Events.DeclareManagedIncident,
    props: incidentProps,
  },
  "openstatus.incident.v1.IncidentService/UpdateIncident": {
    event: Events.UpdateManagedIncident,
    props: incidentProps,
  },
  "openstatus.incident.v1.IncidentService/SetIncidentStatus": {
    event: Events.ChangeManagedIncidentStatus,
    props: incidentProps,
  },
  "openstatus.incident.v1.IncidentService/AddIncidentNote": {
    event: Events.AddManagedIncidentNote,
    props: incidentProps,
  },
  "openstatus.incident.v1.IncidentService/LinkStatusReport": {
    event: Events.LinkManagedIncidentReport,
    props: incidentProps,
  },
  "openstatus.incident.v1.IncidentService/CloseIncident": {
    event: Events.CloseManagedIncident,
    props: incidentProps,
  },
  "openstatus.incident.v1.IncidentService/DeleteIncident": {
    event: Events.DeleteManagedIncident,
    props: incidentProps,
  },
  "openstatus.incident.v1.IncidentService/UpdatePostmortem": {
    event: Events.DraftManagedPostmortem,
    props: incidentProps,
  },
  "openstatus.incident.v1.IncidentService/ApprovePostmortem": {
    event: Events.ApproveManagedPostmortem,
    props: incidentProps,
  },
};

/**
 * Mutating methods that send no event. Listed so the gap is a decision:
 * `pnpm check:rpc` wants every mutating method here or in `RPC_EVENT_MAP`.
 */
export const RPC_UNTRACKED_METHODS = new Set([
  "openstatus.incident.v1.IncidentService/UnlinkStatusReport",
  "openstatus.monitor.v1.MonitorService/TriggerMonitor",
  "openstatus.status_page.v1.StatusPageService/UnsubscribeFromPage",
]);

/**
 * Tracking interceptor for ConnectRPC.
 *
 * Every authenticated call fires an `api_request` event — reads included, and
 * failures too (`success: false`) — so API volume is countable per workspace
 * the same way `mcp_request` counts MCP traffic. V1 REST fires the same event
 * from `apiTrackMiddleware`. Successful calls listed in
 * `RPC_EVENT_MAP` additionally fire their domain event (e.g. `monitor_created`).
 *
 * Requests from the openstatus CLI also carry `cliCommand`/`cliVersion` on
 * `api_request`, and the first request of each CLI run fires one `cli_command`.
 * CLI requests always fire `api_request`; the rest are sampled (see
 * `apiRequestSampleRate`). Domain events are never sampled.
 *
 * Must be placed after authInterceptor (needs workspace context) and
 * validationInterceptor (requests it rejects never reach here, so they are not
 * counted). Unauthenticated calls (HealthService) carry no context and are
 * skipped.
 */
export function trackingInterceptor(): Interceptor {
  return (next) => async (req) => {
    let success = false;
    try {
      const response = await next(req);
      success = true;
      return response;
    } finally {
      // Tracking must never replace the call's own result or error.
      try {
        trackRpcCall(req, success);
      } catch {
        logger.warn("Failed to track RPC call {method}", {
          method: `${req.service.typeName}/${req.method.name}`,
        });
      }
    }
  };
}

type TrackedRequest = Parameters<Parameters<Interceptor>[0]>[0];

function trackRpcCall(req: TrackedRequest, success: boolean) {
  const rpcCtx = req.contextValues.get(RPC_CONTEXT_KEY);

  if (!rpcCtx) {
    return;
  }

  const key = `${req.service.typeName}/${req.method.name}`;
  const mapping = success ? RPC_EVENT_MAP[key] : undefined;
  const cli = parseCliHeaders(req.header);
  const sampleRate = apiRequestSampleRate(cli);

  const events: (EventProps & Record<string, unknown>)[] = [];

  if (sampleRate !== undefined) {
    events.push({
      ...Events.ApiRequest,
      service: req.service.typeName,
      method: req.method.name,
      success,
      sampleRate,
      ...(cli ? { cliCommand: cli.command } : {}),
      ...(cli?.version ? { cliVersion: cli.version } : {}),
    });
  }

  if (mapping) {
    const input = mapping.normalizeInput?.(req.message) ?? req.message;
    const additionalProps = {
      ...parseInputToProps(input, mapping.eventProps),
      ...(mapping.props && !req.stream ? mapping.props(req.message) : {}),
    };
    events.push({ ...additionalProps, ...mapping.event });
  }

  if (events.length === 0) return;

  setupAnalytics(apiAnalyticsIdentity(rpcCtx.workspace, req.header))
    .then((analytics) =>
      Promise.all([
        ...events.map((event) => analytics.track(event)),
        ...(cli ? [trackCliCommand(analytics, rpcCtx.workspace.id, cli)] : []),
      ]),
    )
    .catch(() => {
      logger.warn(
        "Failed to send analytics events for {method} in workspace {workspaceId}",
        { method: key, workspaceId: rpcCtx.workspace.id },
      );
    });
}
