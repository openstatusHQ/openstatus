# Scopes

Every credential (API key, OAuth grant) holds a list of scopes. Every verb,
route and tool requires exactly one. The convention is one shape only:

```
<group>:read | <group>:draft | <group>:write     group ∈ monitors, pages, incidents, notifications, subscribers
```

a ladder: `write` holds everything `draft` does, and `draft` everything `read`
does. `draft` is `write` minus publishing: it runs the verbs that publish
nothing, and a call to a draftable verb is stored as a draft for someone with
`write` to publish (`docs/DRAFTS.md`).

Plus four umbrellas and two values nothing can hold. Nothing else is valid:
`Scope` and `RequiredScope` in `packages/db/src/schema/api-keys/constants.ts`
are string-literal unions, so a typo like `monitor:read` or `page.write` is a
compile error at every `requireScope(ctx, …)`, tool `scope:` and middleware
mount. Lint (`openstatus/services-no-legacy-scope`) rejects a bare `"read"` /
`"write"` in `packages/services` and `apps/server`.

## The 21 values

| Value | Settable | Satisfied by | Meaning |
| --- | --- | --- | --- |
| `monitors:read` | yes | itself, `monitors:draft`, `monitors:write`, `read`, `draft`, `write`, `*` | list and inspect monitors, tags, private locations, monitor incidents, response logs, uptime history, maintenance windows, environment variables (with their values) |
| `monitors:draft` | yes | itself, `monitors:write`, `draft`, `write`, `*` | nothing beyond `monitors:read` today: a monitor can be made public and feeds the status a page shows, so every mutation in this group stays `monitors:write` |
| `monitors:write` | yes | itself, `write`, `*` | create, update, delete monitors and private locations; link tags and notification channels; on-demand checks and probes; open, auto-resolve, acknowledge, resolve, excuse or unexcuse monitor incidents; freeze uptime; create, update, end, delete maintenance windows; create, update, delete environment variables |
| `pages:read` | yes | itself, `pages:draft`, `pages:write`, `read`, `draft`, `write`, `*` | list pages and components, slug and custom-domain lookups, import preview |
| `pages:draft` | yes | itself, `pages:write`, `draft`, `write`, `*` | nothing beyond `pages:read` today: every mutation in this group changes a public page |
| `pages:write` | yes | itself, `write`, `*` | create, update, delete pages, components and groups; provider import (also needs `monitors:write` and `incidents:write`, plus `subscribers:write` when subscribers are included) |
| `incidents:read` | yes | itself, `incidents:draft`, `incidents:write`, `read`, `draft`, `write`, `*` | list status reports, managed incidents, their events, postmortems, maintenances, playbooks; alert sources (token and signing secret never returned), their received events and the alerts they opened; escalation runs; preview a source's mapping; subscriber delivery status and failures of an update; webhook events (a delivery's own event is also readable with `notifications:read`) |
| `incidents:draft` | yes | itself, `incidents:write`, `draft`, `write`, `*` | save a status report or a maintenance, or an update to one, as a draft; list, read, edit and discard drafts; declare, update, acknowledge, set the status of and add notes to managed incidents; draft a postmortem; create and update playbooks |
| `incidents:write` | yes | itself, `write`, `*` | everything `incidents:draft` does, run directly: publish a status report, a maintenance or an update, and publish a draft of one; edit and delete published updates, delete reports, maintenances, incidents and playbooks, and notify subscribers; approve a postmortem; link an incident to a status report; create, reveal, update, rotate the token of, delete alert sources; replay a failed alert event |
| `notifications:read` | yes | itself, `notifications:draft`, `notifications:write`, `read`, `draft`, `write`, `*` | list notification channels (credentials never returned); list webhook endpoints (secrets never returned) and their deliveries, each with its event's type, and read one delivery with its event (type and ids) and the exact body sent |
| `notifications:draft` | yes | itself, `notifications:write`, `draft`, `write`, `*` | nothing beyond `notifications:read` today: channels and webhook endpoints hold credentials and send outside the workspace |
| `notifications:write` | yes | itself, `write`, `*` | create, update, delete channels; send a test notification; create, reveal, update, rotate the secret of, delete webhook endpoints; send a test event; replay a delivery |
| `subscribers:read` | yes | itself, `subscribers:draft`, `subscribers:write`, `read`, `draft`, `write`, `*` | list and count subscribers (emails, webhook targets); the recipients of failed deliveries |
| `subscribers:draft` | yes | itself, `subscribers:write`, `draft`, `write`, `*` | nothing beyond `subscribers:read` today |
| `subscribers:write` | yes | itself, `write`, `*` | create, update, unsubscribe, delete subscribers; test webhooks |
| `read` | yes, legacy | itself, `draft`, `write`, `*` | every `<group>:read`; the audit-log verbs and tools (snapshots span every group) |
| `draft` | yes | itself, `write`, `*` | every `<group>:read` and `<group>:draft`. The default for a new key or grant: an agent that can prepare everything and publish nothing |
| `write` | yes, legacy | itself, `*` | every `<group>:read`, `<group>:draft` and `<group>:write`. Full access for Terraform, the CLI and CI |
| `*` | no | itself | super-admin token and dev keys only. Satisfies everything, including `admin` |
| `admin` | never held | `*` | required by workspace, billing, members, invitations, API keys, OAuth clients, SSO, integrations, and account deletion. No key or grant can reach these |
| `any` | never held | any non-empty credential | public content and docs tools, `get_workspace`, `submit_feedback`, `/v1/whoami` |

Matching lives in one place, `packages/services/src/auth/matches-scope.ts`.

## Presets

| Preset | Scopes | Offered on |
| --- | --- | --- |
| Read only | `read` | API key form, consent screen |
| Draft | `draft` | API key form, consent screen. The default on both: a new key or grant can prepare changes and publish none |
| Read & write | `write` | API key form, consent screen (only when the client requested `write`) |
| Custom | any mix | both |

`scopePresets` in `constants.ts` is the source; the consent screen and the API
key form read it.

## Where each surface enforces

| Surface | Gate | Mapping |
| --- | --- | --- |
| Service verbs | `requireScope(ctx, …)` first line of every exported verb | see the table below |
| V1 REST | `requireGroupScope(group)` per sub-router, `GET`/`HEAD` → `:read`, else `:write` | `/monitor`, `/check` → monitors · `/page` → pages · `/status_report`, `/status_report_update`, `/incident`, `/maintenance` → incidents · `/notification` → notifications · `/page_subscriber` → subscribers · `/whoami` → `any` |
| RPC (ConnectRPC) | `scopeInterceptor` after auth, then the service verb | `MonitorService`, `PrivateLocationService`, `EnvironmentVariableService` → monitors · `StatusPageService` → pages, except methods matching `/subscri/i` → subscribers · `StatusReportService`, `IncidentService`, `MaintenanceService`, `PlaybookService`, `EventService` → incidents · `NotificationService`, `WebhookService` → notifications · `HealthService` unmapped. Read = proto `NO_SIDE_EFFECTS` or `Get*`/`List*`, except the reads in `RPC_WRITE_SCOPED_READS` that return a credential (`GetWebhookEndpoint`), which need `:write`. The methods in `RPC_DRAFT_SCOPED_METHODS` need `:draft`: the ones over a draftable or an internal verb, and every `DraftService` method but `PublishDraft`, its reads included. `DraftService` → incidents |
| MCP, dashboard chat, Slack | tool `scope` filters `tools/list`; the verb gates the call | see the tool table |
| OAuth | `parseScopeParam` validates the request, `decideSession` checks granted ⊆ requested | 18 settable values |

## Service verbs by scope

Checked against the `requireScope` calls by `pnpm check:scopes`, which also
checks the agent tools table below. The RPC handler `sendTestNotification`
checks `notifications:write` itself and is not a verb.

| Scope | Verbs |
| --- | --- |
| `monitors:read` | getMonitor, getMonitorRow, assertMonitorsInWorkspace, listMonitors, listMonitorRows, listMonitorTags, getMonitorStatus, getMonitorSummary, getResponseLog, getResponseLogFacets, listResponseLogs, listResponseLogsInfinite, getHeartbeatState, listHeartbeatStates, listHeartbeatPings, getMonitorIncident, listMonitorIncidents, getMonitorReport, getUptimeHistory, getMonitorUptimeHistory, listMaintenanceWindows, getMaintenanceWindow, listPrivateLocations, getPrivateLocation, getPrivateLocationIdsByMonitor, countScheduledMonitors, listEnvironmentVariables, getEnvironmentVariable |
| `monitors:write` | createMonitor, cloneMonitor, deleteMonitor, deleteMonitors, setMonitorStatus, bulkUpdateMonitors, updateMonitorConfig, updateMonitorGeneral, updateMonitorFollowRedirects, updateMonitorOtel, updateMonitorResponseTime, updateMonitorRetry, updateMonitorNotifiers, updateMonitorSchedulingRegions, updateMonitorTags, syncMonitorTags, updateMonitorHeartbeat, regenerateHeartbeatToken, triggerMonitorRun, runMonitorCheck, streamMonitorPreview, createPrivateLocation, updatePrivateLocation, deletePrivateLocation, setPrivateLocationStatus, createMonitorIncident, autoResolveMonitorIncidents, acknowledgeMonitorIncident, resolveMonitorIncident, excuseMonitorIncident, unexcuseMonitorIncident, freezeMonitorMonth, attachFrozenBadRanges, createMaintenanceWindow, updateMaintenanceWindow, endMaintenanceWindow, deleteMaintenanceWindow, createEnvironmentVariable, updateEnvironmentVariable, deleteEnvironmentVariable, runImport (with `pages:write`, `incidents:write`, and `subscribers:write` when subscribers are included) |
| `pages:read` | listPages, getPage, getPageRow, getPageCustomDomain, assertCustomDomainInWorkspace, getSlugAvailable, listPageComponents, getPageComponent, getPageComponentDailySummary, listPageComponentGroups, previewImport |
| `pages:write` | createPage, newPage, deletePage, updatePageGeneral, updatePageAppearance, updatePageConfiguration, updatePageTimezone, updatePageSubscriptionChannels, updatePageCustomDomain, updatePageCustomTheme, updatePageLinks, updatePageLocales, updatePagePasswordProtection, createPageComponent, updatePageComponent, deletePageComponent, updatePageComponentOrder, createPageComponentGroup, updatePageComponentGroup, deletePageComponentGroup, runImport (with `monitors:write`, `incidents:write`, and `subscribers:write` when subscribers are included) |
| `incidents:read` | incidentSlackReady, listStatusReports, getStatusReport, listIncidents, getIncident, getIncidentBySlackChannel, getIncidentForStatusReport, listLinkedStatusReportIds, listIncidentEvents, getIncidentEvent, getPostmortem, listMaintenances, getMaintenance, getMaintenanceUpdate, listAllIncidents, getIncidentOrThrow, listPlaybooks, getPlaybook, loadPlaybookSection, getPageUpdateDelivery, listPageUpdateDeliveries, listPageUpdateFailures, listEvents, getEvent, listAlertSources, listAlerts, listAlertEvents, getAlertEvent, previewAlertSourceMapping, listAlertSourcePresets, getEscalationPath, listEscalationPaths, dryRunEscalationPath, getEscalationRun, listEscalationRuns, listEscalationRunEvents |
| `incidents:draft` | declareIncident, updateIncident, setIncidentStatus, acknowledgeIncident, addIncidentNote, draftPostmortem, createPlaybook, updatePlaybook, announceDraftForReview; all internal: they publish nothing. The draftable verbs are in the row below: `draftable()` stores a call to one as a draft for this scope, through `saveDraft` |
| `incidents:write` | createStatusReport, updateStatusReport, addStatusReportUpdate, resolveStatusReport, createMaintenance, updateMaintenance, addMaintenanceUpdate (these seven are the draftable verbs: the verb itself refuses anything below `write`, so a call that gets past `draftable()` fails and publishes nothing), generatePostmortemDraft, openIncidentSlackChannel, announceIncidentChange, announceInChannel, deleteStatusReport, updateStatusReportUpdate, deleteStatusReportUpdate, notifyStatusReport, closeIncident, deleteIncident, linkIncidentStatusReport, unlinkIncidentStatusReport, bindIncidentSlackChannel, unbindIncidentSlackChannel, approvePostmortem, deleteMaintenance, updateMaintenanceUpdate, deleteMaintenanceUpdate, notifyMaintenance, deletePlaybook, createAlertSource, getAlertSource (returns the token and signing secret), updateAlertSource, rotateAlertSourceToken, deleteAlertSource, replayAlertEvent, createEscalationPath, updateEscalationPath, deleteEscalationPath, triggerEscalation, acknowledgeEscalationRun, resolveEscalationRun, cancelEscalationRun, updateEscalationRunLiveState, runImport (unless status reports are left out) |
| `notifications:read` | listNotifications, getNotification, getNotificationLimit, listWebhookEndpoints, listWebhookDeliveries (each with its event's type), getWebhookDelivery (with its event's type and ids, the one event read outside `incidents:read`: events are thin, and a delivery is not legible without its event) |
| `notifications:write` | createNotification, updateNotification, deleteNotification, createWebhookEndpoint, getWebhookEndpoint (returns the signing secret), updateWebhookEndpoint, rotateWebhookEndpointSecret, deleteWebhookEndpoint, sendWebhookTestEvent, replayWebhookDelivery |
| `subscribers:read` | listPageSubscribers, countPageSubscribers; `listAuditLogs` / `getAuditLog` hide `page_subscriber` rows without it; `listPageUpdateFailures` (needs `incidents:read`) returns recipients only with it |
| `subscribers:write` | createPageSubscriber, subscribeEmailInWorkspace, updatePageSubscriberChannel, unsubscribePageSubscriber, deletePageSubscriber, sendPageSubscriberTestWebhook, runImport (when subscribers are included) |
| `read` | listAuditLogs, getAuditLog (the audit log spans every group) |
| `admin` | listApiKeys, listIntegrations, listInvitations, getInvitationByToken, listMembers, listGrants, getSlackUserMapping, listSlackUserMappings, getSsoConfig, reconcileSsoDomains, isTrialEligibleWorkspace, getUser, createChatSession, getChatSession, listChatSessions, deleteChatSession, setChatSessionMessages, createApiKey, revokeApiKey (except self-revoke), createInvitation, getInvitation, acceptInvitation, deleteInvitation, deleteMember, transferOwnership, enableSso, disableSso, joinSsoWorkspace, syncSsoDomain, removeSsoDomain, createSsoPortalLink, exchangeCode, revokeGrant, revokeGrantAsOwner, installSlackAgent, uninstallSlackAgent, deleteIntegration, createSlackUserMapping, updateWorkspaceName, updateWorkspacePlan, updateWorkspaceLimits, updateWorkspaceStripeId, markWorkspaceTrialed, previewWorkspaceDowngrade, downgradeWorkspaceToFree, startDowngradeGrace, getDowngradeGrace, restoreDowngradedWorkspace, deleteAccount |
| `any` | submitFeedback, hasSubmittedFeedback, getWorkspace, listWorkspaces, getWorkspaceUsage, saveDraft, listDrafts, getDraft, updateDraft, discardDraft, publishDraft; the last six are the draft verbs, whose group is the one of the verb a draft holds and is known only once the row is read, so each goes on to `requireGroupScope`: `<group>:draft` for all of them, `<group>:write` for publishDraft |

Read verbs that take no `ctx` (status-page visitor paths, cron jobs, token
lookups) carry no scope by design. The lint rule
`openstatus/services-verbs-require-scope` covers every exported services
function that takes a `ServiceContext`, whatever its name or folder. Helpers
taking the caller's `tx` are skipped, since the caller checks, and functions
that write are left to `openstatus/services-mutation-guards`.

The alert ingest (`receiveAlertEvent`, `processAlertEvent`, `sweepAlerts`)
takes no `ctx`: a request is authenticated by its source's token, the
worker acts as the source (`alertSource` actor), and the sweep that expires
stale alerts acts as `system`.

The frozen-uptime sweeps (`runUptimeFreeze`, `refreezeMonitorMonths`,
`backfillFrozenBuckets`) take no `ctx` either: they run across workspaces and
write each row through `freezeMonitorMonth` or `attachFrozenBadRanges` as a
`system` actor of that row's workspace.

## Agent tools by scope

| Scope | Tools |
| --- | --- |
| `monitors:read` | list_monitors, get_monitor, get_monitor_status, get_monitor_summary, list_response_logs, get_response_log, list_private_locations, list_environment_variables |
| `monitors:write` | create_monitor, update_monitor, create_environment_variable, update_environment_variable |
| `pages:read` | list_status_pages, list_page_components |
| `pages:write` | create_status_page, update_status_page, add_page_component, update_page_component, create_component_group, update_component_group |
| `incidents:read` | list_status_reports, get_status_report, list_incidents, get_incident, get_postmortem, list_maintenances, get_maintenance, list_playbooks, get_playbook, list_events, get_event |
| `incidents:draft` | create_status_report, update_status_report, add_status_report_update, resolve_status_report, create_maintenance, update_maintenance, add_maintenance_update, list_drafts, get_draft, update_draft, discard_draft, declare_incident, update_incident, set_incident_status, resolve_incident, add_incident_note, draft_postmortem, create_playbook, update_playbook; the first seven are stored as a draft unless the credential holds `incidents:write` |
| `incidents:write` | publish_draft, update_status_report_update, delete_status_report_update, approve_postmortem, update_maintenance_update, delete_maintenance_update |
| `notifications:read` | list_notifications, list_webhook_endpoints, list_webhook_deliveries |
| `notifications:write` | create_webhook_endpoint, update_webhook_endpoint, delete_webhook_endpoint, replay_webhook_delivery, send_webhook_test_event |
| `read` | list_audit_logs, get_audit_log |
| `any` | get_workspace, search_docs, get_doc_page, search_content, get_content_page, submit_feedback, list_event_types |

No tool uses `subscribers:*` or `admin` on purpose: subscriber emails stay
out of transcripts, and admin is never reachable by a credential. The
`notifications:write` tools manage webhook endpoints only, and no tool
returns a credential: channel config, an endpoint's URL beyond its host and
its signing secret stay out of transcripts (no tool reveals or rotates the
secret), and the environment variable tools return keys, never values.

## What `draft` runs, and what it does not

`draft` exists so an agent can do the work and a person can publish it. Three
kinds of verb, per group:

| Kind | `read` | `draft` | `write` |
| --- | --- | --- | --- |
| Internal: publishes nothing | refused | runs | runs |
| Draftable: registered in `packages/services/src/draft/registry.ts` | refused | stored as a draft | runs, or stored with `draft: true` |
| Public, not draftable | refused | refused | runs |

Left at `write` on purpose, though an agent prompt may call them internal:

- every edit or delete of a row that is already public, every verb that
  notifies or resends to subscribers, `runImport`, and excusing a monitor
  incident, which changes the uptime visitors see;
- `approvePostmortem` and `closeIncident`: a sign-off is the person's, and an
  agent that drafts a postmortem should not be the one approving it;
- every delete, internal rows included: a draft credential adds and edits;
- the monitors group: a monitor can be made public, and its state is what a
  page shows;
- the notifications group: endpoints and channels hold secrets and send data
  out of the workspace.

One thing beside the scope decides whether a draftable call is stored: an
agent turn in Slack or the dashboard chat (`ctx.via === "agent"`) always
drafts and never publishes, whoever it runs as.

## Adding a scope requirement

1. Pick the group from the table above. A new entity joins an existing
   group; a new group is a decision, not a default, and needs a row in
   `scopeGroups`, the presets, the V1 mounts, `RPC_SERVICE_GROUP`, the
   consent grid labels and this file.
2. Write verbs: `requireScope(ctx, "<group>:write")` first line, a verb
   registered as draftable included: `draftable()` is what lets a `draft`
   credential store a call to it. `"<group>:draft"` only for a verb that
   publishes nothing. Read verbs: `requireScope(ctx, "<group>:read")`. Admin:
   `"admin"`. When in doubt between `draft` and `write`, it is `write`.
3. Tools: `scope: "<group>:read" | "<group>:draft" | "<group>:write"`, the
   scope of the verb the tool calls, or `"any"` only for
   data that carries nothing workspace-sensitive. `submit_feedback` is the
   one `any` tool that writes: it stores a row for the openstatus team, not
   workspace data, so it sets no `readOnlyHint`.
4. Tests: a `rejects other-group key` case next to the entity's
   `rejects read-only actor` case.
