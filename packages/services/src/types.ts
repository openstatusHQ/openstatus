// Type re-exports for surface files (routers / handlers) that must reference
// domain row shapes without importing `@openstatus/db` directly once the Biome
// ban is in effect.
//
// Policy: rows + enums only. Insert/select Zod schemas, Drizzle table objects,
// and db-internal types stay inside this package.
//
// Types are added incrementally per domain migration PR to keep the surface
// lean; re-exports are by reference so schema column evolution flows through.

export type {
  Workspace,
  WorkspacePlan,
  WorkspaceRole,
} from "@openstatus/db/src/schema";

export type {
  StatusReport,
  StatusReportStatus,
  StatusReportUpdate,
} from "@openstatus/db/src/schema";

export type { Page, PageComponent } from "@openstatus/db/src/schema";

export type { Maintenance, MaintenanceUpdate } from "@openstatus/db/src/schema";

export type {
  Draft,
  DraftAuthor,
  DraftEntityType,
  DraftStatus,
} from "@openstatus/db/src/schema";

export type { MonitorIncident, Monitor } from "@openstatus/db/src/schema";

export type {
  MonitorTag,
  Notification,
  PageSubscriber,
  PrivateLocation,
} from "@openstatus/db/src/schema";

export type { ApiKey, Invitation, User } from "@openstatus/db/src/schema";

export type {
  Incident,
  IncidentEvent,
  IncidentEventType,
  IncidentSeverity,
  IncidentStatus,
} from "@openstatus/db/src/schema";

export type {
  Event as EventRecord,
  WebhookDelivery,
  WebhookDeliveryStatus,
  WebhookDeliveryTrigger,
  WebhookEndpoint,
  WebhookEndpointDisabledReason,
  WebhookEndpointStatus,
} from "@openstatus/db/src/schema";

export type {
  EscalationPath,
  EscalationRun,
  EscalationRunEvent,
  EscalationRunEventType,
  EscalationRunStatus,
} from "@openstatus/db/src/schema";
