# Inbound alert sources: plan

Status: plan only, no code written. Visual version with diagrams:
https://claude.ai/artifact/CuSHnnNwZhgyMJs6xiM7zC

## Goal

Let outside providers (Alertmanager, Grafana, Sentry, any webhook sender) raise
alerts in openstatus. An alert is deduplicated, has a firing/resolved lifecycle,
and triggers what its source's `action` says. The first action is declaring an
incident. On-call paging and status reports can become actions later without
changing the alert tables.

## Pipeline

```
source (per-source config)        shared by every source
verify -> decode -> map   ->   native alert -> dedup -> alert -> action -> incident
        |
   alert_event (raw, 7 days, replay)
```

- Only verify, decode and map differ between sources, and they are data, not code.
- The native alert is the contract:
  `{ action: trigger|resolve, dedupKey, title, severity, description, sourceUrl, occurredAt, labels }`.
- Severity is the incident scale (`critical`, `major`, `minor`) plus `info`.
  `info` never declares an incident.

## Source kinds

| Kind | Verify | Decode | Map | Step |
|---|---|---|---|---|
| Native | Token in URL; optional Standard Webhooks signature | JSON | None, body is the native alert | 1 |
| Generic webhook | Token in URL, static header, or configurable HMAC | JSON or form | User-written, preview on a captured sample | 2 |
| Alertmanager | Bearer or basic header (it cannot sign) | JSON | Preset, iterates `alerts[]`, key `fingerprint` | 2 |
| Zapier, n8n, Make | Token in URL | JSON or form | Generic webhook with per-tool setup copy | 2 |
| Grafana | HMAC hex, optional timestamp | JSON | Preset, iterates `alerts[]` | 4 |
| Sentry | HMAC over raw body | JSON, type from header | Preset per resource, key `issue_id` | 4 |
| CloudWatch (SNS) | Certificate signature, subscription handshake | SNS envelope | Preset, key `AlarmArn` | 4 |
| Monitors | Internal, no URL | None | Emits native alerts | Later, additive |

## Routing

- URL: `/ingest/<kind>/<token>`. The token alone identifies the source. The
  kind is for people reading a provider's settings; a mismatch is rejected.
- The URL does not say what happens. The source's `action` does.
- Different behaviour for the same provider means another source with its own
  URL and action. Rules on alert content (severity, labels) wait for on-call.
- The URL is one way in. A dashboard "raise alert" button names a source and
  calls the same service function. A public API verb and an MCP tool behind a
  workspace API key are left for later.

## Mapping

Declarative, no expression language. Nothing user-written runs on the server.

- Field forms: `path`, `map` (value table), `default`, `template`, `value`.
- `iterate` turns one request into several alerts. `only` filters requests.
- A value table can map to `ignore` to drop test pings and re-notifications.
- A preset is a folder: config, at least one real payload fixture, setup
  instructions. One shared test runs every fixture through verify, decode, map.
- The fixture is also the dashboard mapping preview and the "send test event".
- A source row stores only overrides. `mapping = null` means "use the preset",
  so preset fixes reach existing sources.
- A kind's name never changes meaning. A changed payload shape is a new kind.
- Preset field paths in the artifact are sketches until checked against real
  payloads.

## Tables

Integer ids, enums as text, JSON as text, timestamps as integer seconds. Every
row carries `workspace_id` (cascade on delete).

### alert_source

One per connected provider or manual entry point.

| Column | Notes |
|---|---|
| id | PK, autoincrement |
| workspace_id | FK |
| name | text |
| kind | preset name; fixed at creation, also in the URL |
| status | `active`, `disabled` |
| token | secret, nullable; unique where not null |
| previous_token, previous_token_expires_at | rotation |
| verify | JSON: mode, header, encoding, prefix, timestamp header |
| signing_secret | only for HMAC modes |
| decode | `json`, `form`, `sns` |
| mapping | JSON overrides; null = preset |
| expire_after_minutes | nullable, off by default |
| action | JSON: none, or declare incident with defaults |
| created_by, updated_by | user; the creator becomes `declared_by` of incidents this source declares |
| last_received_at, created_at, updated_at | timestamps |

Indexes: unique `token` where not null; unique `previous_token` where not null; `workspace_id`.

### alert_event

One row per signal as received. Delivery log and replay input. Rows are deleted after 7 days; bodies sooner.

| Column | Notes |
|---|---|
| id | PK, autoincrement |
| workspace_id, source_id | FK, cascade |
| via | `webhook`, `dashboard`; later `api`, `mcp`, `monitor` |
| delivery_id | sender's delivery id header, if any |
| headers | JSON, allow-listed headers only |
| body | raw text, up to 256 KB; kept for failed events and the latest 50 per source, null on older processed events |
| created_by | user, nullable; who raised it from the dashboard |
| status | `accepted`, `processed`, `failed`, `dropped`, `rejected` |
| error | mapping or decode failure |
| result | JSON: counts of opened, updated, resolved, ignored |
| received_at, processed_at | timestamps |

Indexes: unique `(source_id, delivery_id)` where not null; `(source_id, id)`; `received_at`.

`rejected` rows (bad signature) keep no body.

### alert

The deduplicated record. Mapped fields only, never the provider payload.

| Column | Notes |
|---|---|
| id | PK, autoincrement |
| workspace_id, source_id | FK, cascade |
| dedup_key | text, max 255 |
| status | `firing`, `resolved` |
| severity | `critical`, `major`, `minor`, `info` |
| title, description, source_url | text |
| labels | JSON, string to string |
| event_count | repeats increment it |
| first_seen_at, last_seen_at, resolved_at | timestamps |
| expired | closed by expiry, not by the sender |
| first_event_id, last_event_id | `alert_event`, set null on delete |
| created_at, updated_at | timestamps |

Indexes: unique `(source_id, dedup_key)` where status is `firing`;
`(workspace_id, status, last_seen_at)`; `(status, last_seen_at)`.

### alert_action (step 3)

What the source's action created for an alert. Also how later alerts find the
source's open incident.

| Column | Notes |
|---|---|
| id | PK, autoincrement |
| workspace_id | FK |
| alert_id | FK, cascade |
| source_id | FK |
| target_type | `incident`; later `status_report`, `page` |
| target_id | integer, no FK |
| created_at | timestamp |

Indexes: unique `(alert_id, target_type, target_id)`; `(target_type, target_id)`;
`(source_id, target_type)`.

## How one request flows

1. Look up the token in `alert_source`; reject if the kind in the path differs.
2. Verify on raw bytes. Insert `alert_event` (`accepted`) and enqueue on the
   outbox in one transaction. Return 202.
3. A new `ingest` lane in `apps/workflows` maps the event. Events of one source run
   in order (outbox ordering key).
4. Match each native alert on `(source_id, dedup_key)` among firing alerts.
   Update on match; insert on a trigger without a match; a resolve sets
   `resolved_at`. A trigger after a resolve is a new alert.
5. For a new alert, run the source's action. Reuse the source's incident while
   its status is `open` or `mitigated` and it is not closed (adding a timeline
   entry); declare a new one when it is `resolved`, `canceled` or closed. Then
   insert `alert_action`.
6. A resolve adds an incident timeline entry. It never changes incident status.
7. Mark the event `processed` or `failed`. A failed event can be replayed.

Responses for mapped sources: only 401, 413 and 429 are errors. The native
kind also returns 422 on a schema mismatch.

## Decisions

- **Names.** `alert_source`, `alert_event`, `alert`, `alert_action`. `alert`
  is the central noun because alerts can also come from the dashboard and,
  later, the API, MCP and monitors.
- **Native auth is the source token only.** No workspace API key path for now.
- **Signing is optional per source, the token is not.** A source with a signing
  mode set never accepts an unsigned request.
- **Alerts stay internal for now.** No notification channels on sources
  and no outbound `alert.*` webhook events.
- **Secrets in plaintext for now**, as outbound webhook secrets are today.
- **Dashboard placement.** A new "Alerts" item under Respond, above Incidents.
  The page shows the alert list, with a "Sources" tab for creating sources,
  the setup URL and the recent-requests log. Not called Integrations: that
  name is kept for the separate global-integrations project. Monitor
  notifications are labelled "Notifications" in the sidebar, so "Alerts" is free.
- **Monitors are additive, not migrated.** `monitor_status` and
  `monitor_incident` are untouched. A later monitor source writes an alert next
  to the `monitor_incident` row, which keeps excuse, auto-resolve,
  acknowledgement and its own audit rows.
- **Expiry is off by default.** Only presets for senders that never resolve
  (Sentry issue alerts) turn it on.
- **No daily quota.** A quota would reject alerts during an alert storm. Each
  source has a rate limit, as the heartbeat route has. Requests may be up to
  256 KB, but bodies are kept only for failed events and the latest 50 per
  source (about 13 MB per source at worst). Outbound webhooks keep 1,024
  characters of a receiver's response today.
- **"Internal" means no API, MCP or outbound webhook for alerts.** A declared
  incident still runs its own effects: `incident.*` events, Slack channel,
  reminders.
- **An auto-declared incident always has a person and an actor.** The source
  records who created it (`created_by`), as an API key does, and that user
  becomes `incident.declared_by`, so the Slack invite and reminders reach
  someone. The actor is the source itself: a new
  `{ type: "alertSource"; sourceId: number; userId?: number }` that mirrors the
  `apiKey` actor and replaces the unused `webhook` one. Audit rows read
  `actor_type = "alertSource"`, `actor_id = "42"`; `userId` comes from
  `alert_source.created_by` and feeds `declared_by` through
  `tryGetActorUserId`. The timeline source is `alert` with the alert id as
  reference. An alert raised in the dashboard uses the
  signed-in user for both.
- **Audit the alert, not the request.** Raw events write no audit row (system
  ingest, with the inline lint exemption). Alert opened and alert resolved each
  write one, as `monitor_incident` does. Source changes and manual actions are
  audited as any member action.
- **Token handling.** Request logging redacts the token segment of the path. A
  disabled source answers like an unknown token.
- **Status page reports are not planned.** They would be one more
  `target_type`. Reports are public the moment the row exists, so any later
  work keeps payload text out of public copy and takes page, components and
  impact from source settings.
- **Global integrations is a separate project.** A source is the "row per use"
  level and needs no connection. Presets as folders and a fixed `kind` let a
  catalog list them later without a migration.

## Order of work

1. **Core and native kind.** `alert_source`, `alert_event`, `alert`; the
   `/ingest/native/<token>` endpoint; worker lane; alert lifecycle; source
   management in `packages/services`; per-source rate limit; audit rows; read-only lists. Behind a workspace flag.
2. **Mapping and verification.** Declarative mapping; the three verification
   modes; setup page per source (URL, example body, cURL); recent-requests log
   including rejected requests; preview on a sample; replay; Alertmanager preset.
3. **Actions.** `alert_action`; declare an incident (new `alert` type on
   `DeclareIncidentInput.source`, new `alert` value in `incidentEventSource`);
   dashboard "raise alert" and "resolve" buttons.
4. **More kinds.** Grafana and Sentry presets; the expiry sweep
   (`expire_after_minutes`) that Sentry needs; SNS envelope for CloudWatch,
   whose handshake must fetch Amazon hosts only.

Each step is one migration per branch and must pass `pnpm verify`
(`check:scopes`, `check:audit-logs`, `check:events`, `check:rpc`,
`check:migrations` and the rest).

## Repo conventions the build follows

Checked against `main` on 2026-12-20 and `AGENTS.md`, `REVIEW.md`, `docs/`.

- **Scopes.** No new scope group. `docs/SCOPES.md` fixes the groups to monitors, pages, incidents, notifications and subscribers. Alerts and sources use `incidents:read` and `incidents:write`; a read that returns a source's token needs `:write`, as `GetWebhookEndpoint` does.
- **Worker lane.** Named `ingest`. The `alerts` lane already exists and delivers monitor notifications, for every workspace since the latest main. The new lane polls, because its rows are written by `apps/server`.
- **Audit.** Two entities in `docs/AUDIT_LOGS.md`: `alert_source` (create, update, delete; `token`, `previousToken` and `signingSecret` redacted) and `alert` (create, update). Only three verbs exist, so a resolve is an update. Writes to `alert_event` carry the inline lint exemption for system ingest.
- **Events.** Both entities go in the "audited entities without events" table of `docs/EVENTS.md`: a source is the receiver's own configuration, like `webhook_endpoint`, and an alert is internal for now, like `monitor_incident`.
- **Feature flag.** An entry in `featureWorkspaces` (`packages/services/src/features.ts`) and `requireFeature` in each verb. With the flag off, the ingest URL answers like an unknown token.
- **Plan limits and downgrade.** A count limit `alert-sources` next to `notification-channels`. The downgrade and its preview (`workspace/downgrade.ts`) must cover sources over the free limit.
- **`created_by`, `updated_by`.** References to `user` with set null on delete, as `playbook` has. If the creator is gone or no longer a member when an incident is declared, `declared_by` falls back to `updated_by`, then to the workspace owner.
- **Names across layers.** `alert_source` and `alert` keep one name in service verbs, tRPC procedures and audit actions, with `playbook` as the reference. No RPC service or agent tool is added while alerts are internal.
- **Endpoint and worker.** The ingest route calls a service verb and takes its config as an argument, as `createSlackRoute(config)` does. The worker builds its context like `systemContext`, with the `alertSource` actor.
- **Tests.** One workspace per suite; clean up by that workspace id, never by a row id.

## Repo anchors

- `packages/services/src/incident/declare.ts`: `declareIncident` accepts a source.
- `apps/server/src/routes/heartbeat/index.ts`: template for a token-in-path
  endpoint (capped body read, per-token rate limiter).
- `packages/outbox`, `apps/workflows/src/outbox/index.ts`: outbox kinds and lanes.
- `@openstatus/webhook`: `verify()`, `generateSecret`, `rotateSecret`.
- `packages/services/src/context.ts`: actor types. The unused `webhook` actor
  is replaced by `alertSource`; four switches over actor types follow.

## Open

- **Processing delay.** The worker polls every 5 seconds. Fine for incidents;
  revisit before on-call paging depends on it.
- **Conditions in mapping.** "Resolved if this timestamp exists" (New Relic)
  cannot be expressed; that sender waits for an expression variant.
- **Volume of `rejected` rows.** A sender with a valid token and a bad signature
  can write a row per request. Cap rejected rows per source per day in step 2.
- **Plan limits.** The number of sources each pricing plan allows is not set.
