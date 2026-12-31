import { MethodOptions_IdempotencyLevel } from "@bufbuild/protobuf/wkt";
import { Code, ConnectError, type Interceptor } from "@connectrpc/connect";
import type { RequiredScope, ScopeGroup } from "@openstatus/db/src/schema";
import { matchesScope } from "@openstatus/services/auth";

import { RPC_CONTEXT_KEY } from "./context";

/** Service type name → scope group. HealthService is deliberately absent. */
export const RPC_SERVICE_GROUP: Record<string, ScopeGroup> = {
  "openstatus.monitor.v1.MonitorService": "monitors",
  "openstatus.private_location.v1.PrivateLocationService": "monitors",
  "openstatus.environment_variable.v1.EnvironmentVariableService": "monitors",
  "openstatus.status_page.v1.StatusPageService": "pages",
  "openstatus.status_report.v1.StatusReportService": "incidents",
  "openstatus.incident.v1.IncidentService": "incidents",
  "openstatus.maintenance.v1.MaintenanceService": "incidents",
  "openstatus.playbook.v1.PlaybookService": "incidents",
  "openstatus.event.v1.EventService": "incidents",
  // Every draftable verb is in the incidents group today; the draft verbs
  // check the group of the verb a draft holds.
  "openstatus.draft.v1.DraftService": "incidents",
  "openstatus.notification.v1.NotificationService": "notifications",
  "openstatus.webhook.v1.WebhookService": "notifications",
};

/**
 * `service/method` → scope group, checked before `RPC_SERVICE_GROUP`.
 * Subscriber methods live on StatusPageService but must not be reachable
 * with a `pages:*` key, since they expose emails.
 */
export const RPC_METHOD_GROUP: Record<string, ScopeGroup> = {
  "openstatus.status_page.v1.StatusPageService/SubscribeToPage": "subscribers",
  "openstatus.status_page.v1.StatusPageService/CreatePageSubscription":
    "subscribers",
  "openstatus.status_page.v1.StatusPageService/UnsubscribeFromPage":
    "subscribers",
  "openstatus.status_page.v1.StatusPageService/ListSubscribers": "subscribers",
};

/** Reads that return a credential, so they need the group's `:write`. */
export const RPC_WRITE_SCOPED_READS = new Set([
  "openstatus.webhook.v1.WebhookService/GetWebhookEndpoint",
]);

/**
 * Methods that need `<group>:draft` (docs/SCOPES.md): the draftable verbs,
 * whose wrapper stores the call as a draft; the internal verbs, which publish
 * nothing; and every DraftService method but `PublishDraft`. The draft reads
 * are among them: a draft is unpublished text, which `read` does not cover.
 * Every other mutation needs `<group>:write`.
 */
export const RPC_DRAFT_SCOPED_METHODS = new Set([
  "openstatus.incident.v1.IncidentService/DeclareIncident",
  "openstatus.incident.v1.IncidentService/UpdateIncident",
  "openstatus.incident.v1.IncidentService/SetIncidentStatus",
  "openstatus.incident.v1.IncidentService/AddIncidentNote",
  "openstatus.incident.v1.IncidentService/UpdatePostmortem",
  "openstatus.playbook.v1.PlaybookService/CreatePlaybook",
  "openstatus.playbook.v1.PlaybookService/UpdatePlaybook",
  "openstatus.status_report.v1.StatusReportService/CreateStatusReport",
  "openstatus.status_report.v1.StatusReportService/UpdateStatusReport",
  "openstatus.status_report.v1.StatusReportService/AddStatusReportUpdate",
  "openstatus.maintenance.v1.MaintenanceService/CreateMaintenance",
  "openstatus.maintenance.v1.MaintenanceService/UpdateMaintenance",
  "openstatus.maintenance.v1.MaintenanceService/AddMaintenanceUpdate",
  "openstatus.draft.v1.DraftService/ListDrafts",
  "openstatus.draft.v1.DraftService/GetDraft",
  "openstatus.draft.v1.DraftService/UpdateDraft",
  "openstatus.draft.v1.DraftService/DiscardDraft",
]);

/**
 * Scope a method needs, or `null` for unmapped services. Reads are the
 * methods the proto marks `NO_SIDE_EFFECTS`, with the `Get*`/`List*` prefix
 * as a fallback, minus `RPC_WRITE_SCOPED_READS`.
 */
export function requiredScopeFor(
  serviceTypeName: string,
  method: { name: string; idempotency?: MethodOptions_IdempotencyLevel },
): RequiredScope | null {
  const key = `${serviceTypeName}/${method.name}`;
  const group = RPC_METHOD_GROUP[key] ?? RPC_SERVICE_GROUP[serviceTypeName];
  if (!group) return null;
  const read =
    !RPC_WRITE_SCOPED_READS.has(key) &&
    (method.idempotency === MethodOptions_IdempotencyLevel.NO_SIDE_EFFECTS ||
      /^(Get|List)[A-Z]/.test(method.name));
  if (RPC_DRAFT_SCOPED_METHODS.has(key)) return `${group}:draft`;
  return `${group}:${read ? "read" : "write"}`;
}

/**
 * Transport-level guard after `authInterceptor`. The service verb's
 * `requireScope` stays the real gate; this catches handlers that still
 * query Drizzle inline.
 */
export function scopeInterceptor(): Interceptor {
  return (next) => async (req) => {
    const required = requiredScopeFor(req.service.typeName, req.method);
    if (!required) return next(req);

    const rpcCtx = req.contextValues.get(RPC_CONTEXT_KEY);
    if (!rpcCtx) {
      throw new ConnectError("Missing credentials", Code.Unauthenticated);
    }
    if (!matchesScope(rpcCtx.apiKey.scopes ?? [], required)) {
      throw new ConnectError(
        `API key lacks required scope: ${required}`,
        Code.PermissionDenied,
      );
    }
    return next(req);
  };
}
