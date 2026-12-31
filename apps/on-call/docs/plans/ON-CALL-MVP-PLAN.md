# On-call — consolidated MVP plan

**Status:** Draft
**Date:** 2026-12-05
**Updated:** 2026-12-16
**Scope:** MVP to design-partner beta, with beta voice fallback
**Team model:** One team, one schedule, primary and secondary responders
**Consolidates:** `README.md` and `00`–`14` in this folder

This is the single-document consolidation of the OpenStatus on-call planning
set. It covers product decisions, user journeys, delivery order, and validation.
Detailed implementation specs remain in `apps/on-call/docs/`.

It supersedes earlier ring-rotation assumptions and the earlier five-feature MVP
scope. OpenStatus monitors are not an on-call event source in the MVP.

The numbered source files are kept for history. Where they and this document
disagree, this document wins.

Decisions added after consolidation: a read-only Slack audit mirror on the
generic outbox with DB anchors and the existing shared Slack bot
([§2.7](#27-slack-audit-mirror)), membership-only access that never reads the
workspace role column ([§2.4](#24-scope-assumptions), [§11.1](#111-mvp-access-rule)),
viewer-local time display with one schedule timezone anchor
([§3.2](#32-shift-model)), provider-compatible
webhook auth modes for Datadog, Sentry and New Relic ([§4.8](#48-authentication-and-safety)),
a dashboard-only implementation with all async work in `apps/workflows`
([§2.8](#28-service-boundary)), a dashboard-first build order
([§13.3](#133-milestones)), locked retention posture B
([§12](#12-retention-and-failure-handling)), and a voice wake-up fallback
deferred to beta ([§15.1](#151-locked-decisions)).

## Canonical story

Ana is primary this week. Rui is secondary. A critical event pages Ana. No
acknowledgement after five minutes pages Rui. Mei replaces Ana on Saturday from
14:00 to 18:00. Rui remains secondary. During that window, critical events page
Mei, then Rui. At 18:00, Ana returns. The page records who acknowledged and when.

This scenario is the primary acceptance test for the MVP.

## How to read this document

| Part | Covers |
| --- | --- |
| [1](#1-product-brief) | Problem, user, golden path, principles |
| [2](#2-mvp-scope) | What ships, what does not, success |
| [3](#3-schedule-and-coverage) | User-defined shifts, recurrence, exceptions, overrides |
| [4](#4-event-sources) | Provider webhook sources, auth modes, source setup, event lifecycle, deduplication |
| [5](#5-escalation-pages-and-acknowledgement) | Severity routing, policies, page lifecycle, acknowledgement |
| [6](#6-acknowledgement-awareness-and-audit) | Acknowledgement notifications and audit visibility |
| [7](#7-mobile-and-push) | Expo app, device registration, push, DND, acknowledgement |
| [8](#8-device-readiness) | Readiness levels, schedule warnings, unreachable escalation |
| [9](#9-identity-and-access) | Auth.js v5 tRPC workspace auth, mobile handoff and device token |
| [10](#10-dashboard) | Overview, calendar, source setup, page detail, self-removal |
| [11](#11-permissions-future-scope) | Roles, on-call API scopes, page and audit access (deferred) |
| [12](#12-retention-and-failure-handling) | Retention posture, invalid events, degraded sources, purge (locked) |
| [13](#13-delivery-plan) | Vertical slice, milestones, dependencies, order |
| [14](#14-design-partner-beta) | Recruitment, onboarding, metrics, support, exit gates |
| [15](#15-decisions-and-risks) | Locked decisions, open decisions, risks |
| [16](#16-appendix) | Acceptance-scenario index, mobile app TBD questions |

---

## 1. Product brief

### 1.1 Problem

Small engineering teams receive alerts but do not know who must act, when to
escalate, or whether a human took ownership.

Existing alert channels notify a group. They do not create accountable on-call
coverage.

### 1.2 Target user

- Small team, roughly 3 to 15 engineers.
- Already runs production services and monitoring.
- Has no dedicated reliability staff.
- Needs one rotation, not enterprise scheduling.
- Uses an external monitoring system that can send webhooks.

### 1.3 Product promise

A small team can define who is on call, receive alerts from their monitoring
systems, wake the right person, and see who acknowledged.

### 1.4 Canonical journey

1. A team member creates one team schedule.
2. The member creates dated shifts with primary and secondary responders.
3. The member creates a signing secret for an external event source.
4. A monitoring system sends a critical event.
5. On-call receives the event, selects severity, and pages the primary.
6. Primary does not acknowledge within five minutes.
7. On-call pages the secondary.
8. A responder acknowledges from the notification or dashboard.
9. Escalation stops. The page shows actor and time.
10. The source resolves the alert, or someone resolves the page manually.

### 1.5 Golden path scenario

Ana is primary this week. Rui is secondary. A critical event pages Ana. No
acknowledgement after five minutes pages Rui. Mei replaces Ana on Saturday from
14:00 to 18:00. Rui remains secondary. During that window, critical events page
Mei, then Rui. At 18:00, Ana returns. The page records who acknowledged and when.

This scenario is the primary acceptance test for the MVP.

### 1.6 Product principles

1. **Explicit over inferred.** User chooses shifts, dates, times, and responders.
2. **One accountable owner.** Every shift has a primary. Secondary is backup.
3. **The page is not delivered until a phone receives it.** Delivery state must
   be visible.
4. **Acknowledgement is proof.** A page without a named human is still open.
5. **No silent gaps.** Missing coverage is visible before an incident.
6. **Push is the only paging channel.** No email, SMS, or voice paging in the
   MVP. Slack carries a read-only audit mirror, never a page.
7. **One team.** No team routing, service rules, or cross-team handoff.
8. **Small surface.** Every screen must support the golden path.

### 1.7 User roles

- **Member:** may configure the schedule and sources, acknowledge, and resolve.
- **Responder:** a member assigned as primary or secondary for a shift.
- **Source owner:** deferred. In the MVP any member may manage a source.

The MVP uses workspace membership as the only gate. Owner, admin, and member
permission rules are future scope in [§11](#11-permissions-future-scope).

### 1.8 Success definition

A design partner's engineer, with the phone face down and Do Not Disturb on, is
woken by a page, acknowledges from the notification, and the team sees who has
the page.

### 1.9 Non-goals

- Multiple teams.
- Multiple schedules per team.
- OpenStatus monitors as an on-call source.
- Named vendor OAuth/SDK integrations (provider setup templates and webhook auth modes are in scope).
- Cross-source alert correlation.
- Email, SMS, or voice paging.
- Paging, acknowledging, or resolving from Slack.
- Per-page Slack channels.
- User-level timezone routing.
- Automatic incident creation.
- On-call pay, swaps, or multi-day leave.

---

## 2. MVP scope

### 2.1 MVP capabilities

1. One team schedule.
2. User-defined dated shifts with primary and secondary responders.
3. Shift recurrence and per-occurrence exceptions.
4. Role overrides for a date and time window.
5. Short self-removal with full-cover check.
6. Generic webhook event sources with provider-compatible auth modes.
7. Source severity mapping and routing.
8. Escalation from primary to secondary.
9. Page acknowledgement from dashboard and notification.
10. Native push through the Expo app, including Do Not Disturb bypass.
11. Read-only Slack audit mirror of the page timeline.

### 2.2 Required surfaces

#### Dashboard

- Current primary and secondary.
- Shift calendar with four-week preview.
- Create and edit dated or recurring shifts.
- Event-source list and setup.
- Page list and page detail.
- Acknowledgement.
- Self-removal.
- Missing coverage and delivery warnings.
- Slack mirror setup and status.

#### Mobile app

- Sign in through the dashboard browser handoff.
- Hold an opaque device token in SecureStore.
- Register device.
- Grant notification permission.
- Grant Android Do Not Disturb access.
- Receive a test page.
- Receive a real page.
- Acknowledge from notification.
- Show current notification and DND state.

#### Server and background

On-call runs inside the existing dashboard/platform services; there is no
separate deployable.

- Receive and persist provider webhook events (dashboard API route + services).
- Normalise, deduplicate, and route events.
- Resolve the active shift and role.
- Run escalation, including delayed `oncall.escalation` outbox rows.
- Send push and record delivery state (apps/workflows outbox handler).
- Verify device tokens and enforce workspace membership where applicable.
- Emit audit history.
- Mirror the page timeline to one Slack channel, best-effort (apps/workflows
  outbox handler).
- Run scheduled maintenance (retention purge, token expiry, degraded source)
  from `apps/workflows`.

### 2.3 Explicit exclusions

- OpenStatus monitor event adapter.
- Provider-specific adapters.
- OAuth connections to monitoring tools.
- Cross-source alert merging.
- Service-name or label routing.
- Team routing and follow-the-sun.
- Email, SMS, and voice paging.
- Acknowledging, resolving, or reassigning from Slack.
- One Slack channel per page.
- User-level timezone routing.
- On-call swaps and multi-day leave.
- Repeating rotation blocks.
- Automatic incident creation.
- Public API or Terraform provider.
- Role-based on-call permissions and on-call API scopes.
- A separate on-call deployable, worker process, or service-to-service HMAC API.
- Raw event payload viewer (raw payload is never stored in the MVP).
- Billing enforcement.

### 2.4 Scope assumptions

- One workspace represents one on-call team in the MVP.
- One schedule is active per team.
- A shift has one primary and at most one secondary.
- The primary can be paged immediately.
- The secondary can be paged after the escalation delay.
- Third and later responders are not paged in the MVP.
- Events from different source instances are not correlated.
- Source events may open, update, or resolve an alert.
- A page can also be resolved manually.
- Any workspace member may configure on-call, acknowledge, and resolve.
- A source secret is shown once at creation or rotation and never returned again.
  The previous secret remains accepted for a 24 h rotation grace window.
- Source auth is one of: Sentry hex HMAC of the raw body, a static bearer header
  token for Datadog/New Relic, or optional Standard Webhooks for scripted senders.
- Event identity and alert identity are required payload mappings, not headers.
- Maximum request body is 1 MiB; mapped title is capped at 512 chars and summary
  at 2 KiB.
- Raw event payloads are never stored and never displayed in the MVP.
- On-call tables live in `packages/db` and share the single migration history.
- Readiness warns on an unready responder. It does not block a shift save.
- On-call reads workspace membership only. It never reads the workspace role
  column.
- A workspace configures at most one Slack mirror channel in the MVP.
- Shift times are authored against the schedule's IANA timezone anchor and
  stored as UTC instants. Every date and time is displayed in the viewer's
  current browser/device timezone; no per-user timezone is stored. Timezone
  never affects routing, paging delay, coverage, readiness, quiet hours or
  delivery.
- A verified phone number is a beta field. The MVP has no voice channel.

### 2.5 MVP success conditions

1. A design partner configured a real external webhook without engineering help.
2. A real critical event reached a phone with Do Not Disturb enabled.
3. Primary did not acknowledge; secondary was paged.
4. A responder acknowledged from the notification.
5. Dashboard showed actor and acknowledgement time.
6. A role override routed pages correctly for its window.
7. Expired override restored the original shift assignment.
8. A coverage gap was visible before it caused a missed page.
9. No duplicate page was created by repeated source delivery.
10. A service restart did not lose a persisted event or escalation.
11. A terminal delivery failure escalated without waiting the full delay.
12. Source activation was blocked while the workspace had no Ready device.
13. A page appeared in the configured Slack channel with one message per
    lifecycle event and no page delay caused by a Slack failure.

### 2.6 First demo

The first demo is not a rotation calculator or a database walkthrough.

It is:

```text
Create source -> send real payload -> page real phone -> acknowledge ->
dashboard shows person and time
```

Everything before that is preparation. Everything after it expands reliability
or usability.

### 2.7 Slack audit mirror

A design partner's team already lives in Slack. The mirror gives them the page
timeline where they work, without making Slack part of the paging path.

#### Shape

- One channel per workspace. The user picks or types `#on-call`; the server
  resolves it to a channel ID and stores the ID with the name as a display cache.
- Reuse the workspace's existing Slack agent install (`integration` row,
  `name = "slack-agent"`). If Slack is already connected for status-page
  subscriptions there is no second install or reconnect: the same bot token posts
  status-page updates and on-call pages. If not connected, the existing dashboard
  install flow connects it once. The mirror row stores team ID + channel ID, so a
  reinstall that rotates the bot token keeps working without re-picking a channel.
- One root message per page: severity, title, source, primary, secondary,
  current step, state, and a link to the page.
- Every lifecycle event is a thread reply under that root message.
- The root message is re-rendered on acknowledgement and resolve, so the card
  always shows the current owner and state.

Thread replies cover: page created, step fired and target, delivery failure,
acknowledgement actor, time and surface, resolve, and reopen. Shift published,
override created, and source degraded are optional and off by default.

#### Rules

- The mirror is asynchronous and best-effort. A Slack failure never blocks,
  delays, reopens, or escalates a page.
- A failed mirror send appears as a warning on the page timeline, not as a
  delivery failure.
- The mirror contains no raw payload, no source secret, no phone number, and no
  provider diagnostics.
- The database timeline is the source of truth. Slack retention is Slack's.
- Membership gates mirror configuration. The workspace role column is not read.
- Mention a responder through the existing `slack_user` mapping and fall back to
  a display name when unmapped.
- The mirror uses only the existing Slack bot scopes. Adding a scope would be a
  shared-app manifest change and force reconnect for subscriptions too.

#### Data

| Table | Holds |
| --- | --- |
| `on_call_slack_mirror` | Workspace, nullable `schedule_id`, Slack team ID, channel ID, cached name, enabled, connection state (`needs_reconnect`) |
| `on_call_page_event` | Append-only page timeline: `id` (autoincrement so audit `entityId` is never reused after purge), `page_id`, `kind`, `surface`/source, actor, typed `payload`, `created_at`; indexed by `(page_id, created_at, id)`. Every append emits `on_call_page_event.create` in the same transaction; rows are never updated and are deleted only by retention purge (batched, no per-row audit) or page cascade |
| `on_call_slack_anchor` | Root message pointer per mirror and page: channel ID, `root_ts`, message metadata with page ID |
| `outbox` row, kind `oncall.slack.mirror` | One row per mirror and event: dedup key, subject key, ordering key, status, attempts, deadline, error |

The mirror row stores no credential. Resolve the bot token at send time from the
existing `integration` row (`name = "slack-agent"`, matching team), as the
page-subscriber Slack channel does. The Slack message carries metadata with the
page ID.

Mirror outbox kind configuration:

- `deadlineSeconds: 300`, `retentionDays: 30`,
  `backoff: { baseSeconds: 5, capSeconds: 60 }`.
- `dedupKey`: `oncall:page:<pageId>:evt:<eventId>`.
- `subjectKey` and `orderingKey`: `oncall:page:<pageId>:mirror`, distinct from
  the escalation subject key.
- Enqueue in the same transaction that appends the timeline event, so the
  mirror row exists iff the event exists.
- Terminal Slack errors (`channel_not_found`, `is_archived`, `invalid_auth`,
  `token_revoked`, `missing_scope`, …) return `dead` immediately rather than
  retrying; mark mirror `needs_reconnect` and write a timeline warning.
  Non-terminal errors retry via outbox backoff; `onDead` writes the warning.

#### Boundary with the rest of the platform

On-call tables live in `packages/db`; the domain verbs that write them
and the outbox kind declaration live in `packages/services`; the Slack handler
and lane drain live in `apps/workflows` on the `oncall` lane. There is no
on-call worker process. The existing Redis anchor store stays for status-page
subscriptions; on-call mirrors use the DB anchor because they belong to page
state, root cards are re-rendered on ack/resolve, and the timeline needs a
durable readable record.

Shared Slack mechanics are extracted into `packages/slack`: the WebClient
factory (single-attempt option), bot-token lookup contract, error classification
(channel-gone vs token-invalid vs retry) and scope helpers. `packages/subscriptions`
is refactored onto it. On-call owns its page-card builder and its own error
reaction; the status-page block builders stay in `packages/subscriptions`.

#### Extending later

Two levels are designed for and not built:

| Level | Adds | Trigger |
| --- | --- | --- |
| 2 | Acknowledge and resolve buttons on the card, actor resolved through `slack_user` | Partners ask to ack without opening the app |
| 3 | One channel per page, responders invited, card pinned | One channel becomes an unreadable firehose |

Both are reachable without reworking delivery:

- `resolveMirrorsForPage` returns `MirrorTarget[]`. Today it returns the
  workspace channel; level 3 returns the page channel too.
- The outbox payload keys on mirror ID, not channel ID, so a per-page channel is
  a new mirror row rather than a new delivery path.
- The root card is updated from day one, so level 2 adds an actions block to an
  existing message instead of re-posting.
- Root messages carry Slack message metadata with the page ID, so an interaction
  can map back to a page without a lookup.
- The acknowledgement `surface` field already exists; `slack` is reserved in it.
- No extra Slack scopes are needed. The install already grants `chat:write`,
  `channels:read`, `channels:manage`, `channels:join`, and
  `channels:write.invites`.

#### Acceptance scenarios

1. Member connects `#on-call`; the server stores a channel ID and shows a
   successful test message.
2. A page creates one root message; each lifecycle event adds one thread reply.
3. Acknowledgement updates the root card with the actor and time.
4. Slack API failure shows a timeline warning and the page still escalates on
   schedule.
5. A renamed channel keeps receiving messages because the ID is unchanged.
6. Revoking the Slack install marks the mirror as needing reconnect instead of
   retrying forever.
7. A workspace already connected Slack for status-page subscriptions connects
   `#on-call` without a second install or reconnect.

### 2.8 Service boundary

On-call is implemented **inside the existing dashboard and platform services**;
there is no separate `apps/on-call` deployable, worker, or service-to-service
HMAC API. `apps/server` is not in the paging path.

| Layer | Where it lives |
| --- | --- |
| Dashboard UI | `apps/dashboard` (`/on-call` and sub-routes use existing session + workspace cookie) |
| API surface | `packages/api` tRPC procedures behind dashboard `/api/trpc/lambda` and `protectedProcedure` |
| Domain mutations + outbox kinds | `packages/services` on-call modules (normal services conventions: `emitAudit`, scope lint, etc.) |
| Schema + migrations | `packages/db` shared migration history (0104+) |
| Async workers, retries, timers, scheduled tasks | `apps/workflows` outbox `oncall` lane + `SCHEDULED_TASKS` |
| Public webhook + mobile HTTP entrypoints | Dashboard API route handlers (verify/persist/enqueue; call services) |

The rule: **state machines and synchronous HTTP entrypoints live in the
dashboard route handlers + `packages/services`; anything async or scheduled
lives in `apps/workflows`.** `apps/workflows` calls services verbs directly as
`actor: { type: "system", job }`; it never writes raw SQL to on-call tables.
If an async capability is missing, add it to `apps/workflows` — do not add a
second worker.

| Job | Owner | Why |
| --- | --- | --- |
| Webhook ingest: auth, raw-body verify, map, dedupe, page create | Dashboard API route + `packages/services` transaction | Page path |
| Shift and override resolution, page creation | `packages/services` in the request transaction | Page path |
| Push delivery with retries + receipts | `apps/workflows` outbox handler (`oncall` lane / Expo client) | Async delivery |
| Escalation step after the delay | `apps/workflows` `oncall` lane claims delayed `oncall.escalation` outbox row (`delaySeconds: 300`, `deadlineSeconds: 120`), calls services `advanceEscalation`; minute `oncall-escalation-sweep` safety task | Must not wait on a cron tick or lose on restart |
| Slack mirror outbox drain | `apps/workflows` `oncall` lane handler | Best-effort, owns the kind |
| Retention purge | `apps/workflows` `SCHEDULED_TASKS` → services verb (`system` actor) | Daily maintenance |
| Device-token expiry sweep | `apps/workflows` `SCHEDULED_TASKS` → services verb | Daily maintenance |
| Source-degraded detection | `apps/workflows` `SCHEDULED_TASKS` → services verb | Threshold check |
| Readiness | Computed live, no job | Never stored as a flag |

The `oncall` outbox lane polls at `pollMs: 1000` because its rows are written by
the dashboard (outside workflows), like the existing `fanout`/`webhooks` lanes.
The workflows in-process scheduler stays for wall-clock maintenance only; the
five-minute escalation timer is a durable delayed outbox row plus a safety
sweep, never a primary cron tick. Cloud Tasks is not used.

Dashboard tRPC procedures use the existing auth chain: Auth.js v5 session →
`workspace-slug` cookie → `resolveActiveWorkspace`, so `ctx.user`/`ctx.workspace`
are resolved by `protectedProcedure`; the workspace never comes from request
body. No second auth store, no HMAC claim, no browser on-call token.

Because mutations live in `packages/services`, the repo's service rules apply:
`emitAudit` on writes, `docs/AUDIT_LOGS.md` + `packages/db` audit catalog
entries, the `docs/EVENTS.md` decision for each entity, scope literals for read
verbs, and `pnpm verify`. On-call tests join the existing `services`/`workflows`
test legs (`createTestWorkspace`); no new deployable, Dockerfile, test leg, or
`oxlint` DB exemption.

---

## 3. Schedule and coverage

### 3.1 Decision

User-defined shifts replace automatic rotation order.

A shift is the source of truth for who is on call. No hidden cycle, anchor week,
participant ring, or computed next responder.

### 3.2 Shift model

Each shift has:

- Schedule.
- Start date and local time.
- End date and local time.
- Primary responder.
- Secondary responder, optional.

The schedule owns one IANA timezone. It is the **authoring, recurrence and DST
anchor only**: shift start/end local times are entered in that timezone with a
live preview in the viewer's local time. All shift instants are stored in UTC.

No per-user timezone is stored in the MVP. **Every date and time in the product
is displayed in the viewer's current browser/device timezone**, converted from
UTC, with the zone shown beside it. The schedule editor also shows the schedule
reference zone when it differs. The schedule anchor is collected once during
setup and is read-only after creation in the MVP; editing it is post-MVP.

Timezone is presentation and recurrence interpretation only. It never affects
routing, paging delay, coverage, shift boundaries, readiness, quiet hours or
delivery. Follow-the-sun coverage remains an explicit set of regional shift
series, never a calculation from a viewer's timezone. A page is delivered to
the assigned responder regardless of their local hour; quiet hours never
suppress a page.

Shift boundaries are exact. New shift owns its start instant. Previous shift
stops at that same instant.

### 3.3 Coverage rule

At any instant, exactly one shift should cover the team.

- Overlapping shifts are rejected.
- Missing coverage is allowed with a visible warning.
- Missing secondary is allowed with a visible warning.
- Primary and secondary cannot be the same person.
- Responders must be workspace members.
- An unready responder is allowed with a visible warning and confirmed save.
- Shift start must be before shift end.
- A shift cannot start or end in the past when created.

### 3.4 Recurrence

MVP recurrence applies to one shift series at a time.

Patterns:

- One time.
- Every day.
- Selected weekdays.
- Every N weeks.
- End on a chosen date.

Each series has one start time, one duration, primary, secondary, and end date.

Generated occurrences are real dated shifts. They appear in the calendar and can
be inspected individually.

### 3.5 Three-person rotation without hidden order

A three-week rotation is expressed as three independent series:

| Series | Cadence | Primary | Secondary |
| --- | --- | --- | --- |
| A | Every 3 weeks | Ana | Rui |
| B | Every 3 weeks, one week later | Rui | Mei |
| C | Every 3 weeks, two weeks later | Mei | Ana |

User chooses the dates and assignments. No system order is inferred.

Repeating rotation blocks are deferred until partners request them.

### 3.6 Editing rules

Edits offer:

- This shift only.
- This shift and future occurrences.
- Entire series.

Rules:

- Past shifts are immutable.
- Current shift cannot be silently rewritten.
- Immediate current-shift change uses override.
- This-shift-only edit creates an exception.
- This-and-future edit starts a new series from the selected occurrence.
- Entire-series edit affects future occurrences only.
- Audit records create, edit, cancel, and exception actions.

### 3.7 Exceptions

A user may:

- Change primary or secondary for one occurrence.
- Change start or end for one occurrence.
- Cancel one occurrence.
- Restore the occurrence to its series value.
- See an exception marker in calendar and list.

### 3.8 Conflict handling

Before saving any one-time shift or series:

- Check overlap against all existing shifts.
- Check duplicate occurrences.
- Check current and future coverage gaps.
- Check missing secondary.
- Check primary and secondary are different people.
- Reject overlaps and same-person assignments.
- Warn on gaps and missing secondary.

Overlap result must name conflicting shifts and affected dates.

### 3.9 Overrides and self-removal

Override replaces a role for a window without editing the shift.

- Targets primary or secondary.
- Has explicit start and end.
- Overlaps on same role are rejected.
- Different roles may overlap.
- Override wins over shift assignment.
- Override expiry restores shift assignment.
- Override may cross a shift boundary and remains active for its role.

Saturday 14:00–18:00:

| Role | Person | Source |
| --- | --- | --- |
| Primary | Mei | Override |
| Secondary | Rui | Shift |
| Off | Ana | Shift displaced |

At 18:00, Mei override expires and Ana returns.

Self-removal uses the same override path, but only after checking another
engineer covers the entire requested window.

### 3.10 Preview

- Four-week calendar is the default preview.
- Calendar shows shift, primary, secondary, override, gap, and exception state.
- Week and list views share the same data.
- No separate preview calculation path.

### 3.11 Acceptance scenarios

1. Create one exact dated shift.
2. Create weekly shift series with an end date.
3. Create every-three-week series.
4. Four-week preview shows all expected occurrences.
5. Edit one occurrence; others unchanged.
6. Edit this and future; past unchanged.
7. Cancel one occurrence; gap warning appears.
8. Overlap rejected with conflicting shift named.
9. Duplicate occurrence handled without duplication.
10. Current shift cannot be silently changed.
11. Mei override makes Mei primary and keeps Rui secondary.
12. Override expiry restores Ana.
13. Missing secondary warning is visible.
14. Daylight saving preserves the chosen local start and end time at the
    schedule anchor.
15. A viewer in another timezone sees shift, override and page times converted
    to their current timezone with the zone labeled, while the routed
    responder and paging instants are unchanged.
16. Changing a viewer's timezone (or viewing from another zone) never changes a
    shift boundary, escalation delay, coverage result or page recipient.

---

## 4. Event sources

### 4.1 Decision

A generic webhook event source with provider-compatible auth is the only MVP
event source. Provider setup templates for Datadog, Sentry, and New Relic are UI
presets (auth instructions + suggested field mapping + sample payload), not
runtime adapters; named provider OAuth/SDK adapters come after MVP.

OpenStatus monitors are excluded. Multiple source instances are allowed per
workspace.

### 4.2 Source model

Separate:

- **Source type:** adapter definition. Only generic webhook exists (provider templates are UI presets).
- **Source instance:** `on_call_event_source`, workspace-owned connection with its own secret and mapping.
- **Event:** `on_call_source_event`, one received delivery, normalized fields only.
- **Parse failure:** `on_call_parse_failure`, invalid payload record: reason, source, time, payload hash, no body.
- **Alert:** stable condition shared by open, update, and resolve events.

Every event belongs to one source instance. Every page belongs to one source
instance and one alert.

Events from different sources are not correlated in the MVP.

### 4.3 Source setup journey

1. A member selects Generic Webhook and a provider template (Datadog, Sentry,
   New Relic, or Custom).
2. A member names the source.
3. System shows the endpoint and the auth setup for that mode:
   - Sentry: the Client Secret is configured in Sentry's integration and used to
     verify `Sentry-Hook-Signature`;
   - Datadog / New Relic: a generated bearer token copied into the provider's
     custom header (`Authorization: Bearer <token>`);
   - Custom: optional Standard Webhooks signing secret / copyable signed sample.
4. A member triggers a test notification from the provider (all three support
   it) or sends a signed sample.
5. System shows the parsed event: action, alert identity, event identity,
   severity, title, summary, and time.
6. A member maps provider fields and severity values from the suggested mapping.
7. A member selects escalation route for each severity and a required default.
8. A member sends a test page.
9. Responder acknowledges the test page.
10. A member activates the source.

Source remains inactive until a valid sample and test page complete.

### 4.4 Field mapping

Required mapping:

- Event identity (a JSON path in the payload; not a header).
- Alert identity.
- Action: open, update, resolve.
- Severity.
- Title.

Optional mapping:

- Summary.
- Occurred time.

Provider templates suggest JSON paths for these fields; the operator can edit
them. Provider severity maps to critical, major, or minor. Unknown severity uses
the source fallback and records a warning.

Limits: maximum request body 1 MiB; mapped title at most 512 characters and
summary at most 2 KiB. Over-limit bodies are rejected 413 before parsing.

No user-written code, scripts, or arbitrary transforms.

### 4.5 Alert identity and deduplication

| Identity | Purpose |
| --- | --- |
| Event identity | Stop one delivery from taking effect twice |
| Alert identity | Connect open, update, and resolve for one condition |

Rules:

- Same event identity: accept idempotently, no second side effect.
- Same alert identity while open: update at most, never create second page.
- Same alert identity after resolve: new occurrence and new page.
- Different source instances: separate alerts.

Mapping must require a stable alert identity. Whole-payload hashes are not
accepted because changeable fields make them unstable.

### 4.6 Lifecycle

#### Open

Creates alert and page through severity route.

#### Update

Updates page metadata. Provisional behaviour: record severity change but do not
reroute or restart escalation on an active page.

#### Resolve

Resolves the matching page and stops escalation. No matching alert is recorded as
unmatched and pages nobody.

A source without resolve events produces pages that resolve manually.

### 4.7 Severity routing

Each source instance has:

- Provider severity mapping.
- Route per internal severity.
- Action to page or not page.
- Required default route.

Example:

| Severity | Action |
| --- | --- |
| Critical | Critical policy |
| Major | Standard policy |
| Minor | Do not page |

No team rules, service labels, or expression language in the MVP.

### 4.8 Authentication and safety

Three auth modes are supported. A provider setup template selects the mode and
prefills the provider instructions and suggested mapping; it is not a runtime
adapter.

| Auth mode | Used by | Verification |
| --- | --- | --- |
| `hmac-sha256-body-hex` | Sentry internal-integration webhooks | `Sentry-Hook-Signature` is the lowercase hex HMAC-SHA256 of the raw request body keyed with the integration Client Secret; compare constant-time. `Sentry-Hook-Timestamp` is an optional best-effort freshness check (±300 s) and is not part of the signed content. |
| `header-token` | Datadog webhooks, New Relic webhook destinations | Static secret sent in `Authorization: Bearer <secret>` (both support custom headers). Constant-time compare against current, then previous while grace lasts. No body signature; HTTPS-only. |
| `standard-webhooks` (optional) | Internal or scripted senders | Reuses `@openstatus/webhook` `verify`: `webhook-id`, `webhook-timestamp`, `webhook-signature` (`v1,<base64>` over `id.timestamp.body`). Not used by the three provider templates. |

Common rules:

- Per-source shared credential; shown only at creation or rotation and never
  returned again.
- Secret columns: `secret`, `previous_secret`, `previous_secret_expires_at`.
  Rotation accepts the previous secret for 24 hours
  (`SECRET_ROTATION_GRACE_SECONDS = 86_400`), then clears it. This covers Sentry
  too while the operator updates the integration Client Secret.
- Raw body is read as text and verified **before** JSON parsing. Enforce the
  1 MiB body cap on `Content-Length` and on the bounded read; reject 413 before
  parse. Apply the field caps in §4.4.
- Event identity and alert identity are required payload mappings (§4.4).
- Replay rejection: Sentry timestamp ±300 s (best-effort, not signed);
  Datadog/New Relic rely on dedupe on mapped event identity plus header-token
  secrecy. Duplicate event identity returns 200 with no new effect.
- Per-source request rate limit.
- Credential revocation; source disable without deleting history.
- Missing/malformed/bad credential → 401 auth-failure count; stale Sentry
  timestamp → 401 replay count (§12.4).
- The source identifier in the URL does not authenticate; the credential does.

### 4.9 Failure handling

- Invalid credential: reject and page nobody.
- Invalid payload: record failure and page nobody.
- Unknown severity: use fallback, record warning.
- No route: use default route.
- Duplicate event: success without effect.
- Disabled source: never page; returns 410 Gone (see §12.6).
- Persistence failure: return failure so sender retries.
- Paging failure after persistence: retry from stored event.

The full invalid-event taxonomy, including status codes and what is stored, is in
[§12.4](#124-invalid-event-taxonomy).

### 4.10 Operator visibility

Source detail shows:

- Enabled state.
- Endpoint.
- Rotation and revocation.
- Last event time.
- Last successful page time.
- Last authentication error.
- Last validation error.
- Duplicate count.
- Route miss count.
- Test state.
- Activation blocked while the workspace has no Ready device.

Normalized fields and failure reasons are shown. Raw payloads are not displayed
in the MVP. Readiness is defined in [§8](#8-device-readiness).

#### Audit boundary for inbound provider events

Inbound provider deliveries are operational data, not audit-log entries:

- Accepted normalized events live in `on_call_source_event` (90 days, 90-day
  class in §12.2); invalid records live in `on_call_parse_failure` (30 days, no
  body); dedupe identity lives 30 days (§12.2).
- No `emitAudit` row per accepted delivery, duplicate, parse failure, auth
  failure, replay rejection, disabled-source rejection, rate-limit rejection,
  push delivery attempt, or outbox row. These use source counters
  (last auth/validation error, duplicate count, route miss count, rejected
  count) and the event log.
- Provider source configuration changes are audited:
  `on_call_event_source.create` / `.update` (mapping, severity routes,
  enable/disable, credential rotation/revocation; deletion only if a delete
  source action is added — MVP exposes disable instead). `secret` and
  `previousSecret` are redacted to `[redacted]` in audit snapshots while
  `changed_fields` still records the rotation. Source secret rotation grace is
  24 h.
- This is the documented "system ingest / delivery bookkeeping" exception in
  the repo audit conventions, alongside status-page subscriber ingest.

### 4.11 Open items

- Active-page severity update behaviour.
- First named provider runtime adapter after MVP (provider setup templates and
  auth modes are in the MVP).
- Mapping version behaviour when configuration changes.

Retention, invalid-event handling, and degraded-source rules are locked in
[§12](#12-retention-and-failure-handling).

### 4.12 Acceptance scenarios

1. Two source instances receive events independently.
2. Same delivery twice creates one effect.
3. Same alert open twice creates one page.
4. Resolve closes only matching alert.
5. Resolve before open recorded unmatched.
6. Unknown severity uses fallback.
7. Invalid payload wakes nobody and is visible.
8. Disabled source cannot page.
9. Source secret rotation does not break configured source.
10. Two sources reporting same outage create two pages, as designed.
11. Sentry hex HMAC accepts a valid raw-body signature and rejects a tampered
    body or missing signature.
12. Sentry timestamp outside ±300 s is rejected as replay.
13. Datadog and New Relic auth succeeds with the configured header token and
    rejects a missing or wrong token.
14. Rotating a source credential accepts the previous value during the 24 h
    grace and rejects it after.
15. A request body over 1 MiB returns 413 before parsing.

---

## 5. Escalation, pages, and acknowledgement

### 5.1 Flow

```text
Event -> severity route -> escalation policy -> active shift ->
primary page -> delay -> secondary page -> acknowledgement or resolve
```

### 5.2 Severity route

- Severity belongs to incoming event.
- Route maps severity to escalation policy or no-page action.
- Default route is required.
- Unknown severity uses source fallback.
- Severity does not alter schedule.

### 5.3 Escalation policy

MVP policy shape:

1. Page active shift primary immediately.
2. Wait escalation delay.
3. Page active shift secondary if still unacknowledged.
4. Stop after secondary.

Default delay: five minutes. Whether it is fixed or configurable remains open.

Third and later responders are not paged in MVP.

No fallback channel exists in the MVP. A page is delivered by push only. The
Slack mirror is an audit copy that never counts as delivery. In beta, a voice
call retries the same step after its push attempts are terminal; it never adds a
step or changes the order.

Device readiness changes the wait, not the step order.

- If the target has no reachable device, record an unreachable step and escalate
  immediately.
- Transient push errors retry three times within 30 seconds before the step is
  terminal.
- Accepted delivery without acknowledgement keeps the five-minute delay.
- A terminal failure for every device of a step counts as no acknowledgement.
- With no secondary, keep the page open and show the unreachable warning.

Delay transport: when a step fires, its next escalation wait is persisted as
`next_escalation_at` and a delayed `oncall.escalation` outbox row
(`delaySeconds: 300`, `deadlineSeconds: 120`). The `apps/workflows` `oncall`
lane (`pollMs: 1000`) claims the due row and calls the services verb
`advanceEscalation(pageId, expectedStep)`, which compare-and-sets on page state
and resolves the roster active at fire time. Acknowledge/resolve cancel the
escalation subject row; a terminal failure for all devices of a step cancels it
and advances immediately. A minute `oncall-escalation-sweep` scheduler task
catches expired or missing rows using `next_escalation_at`. No Cloud Tasks and
no primary cron paging.

Readiness is defined in [§8](#8-device-readiness).

### 5.4 Golden path

- Ana primary, Rui secondary.
- Critical event pages Ana.
- Five minutes pass without acknowledgement.
- Rui is paged.
- Rui acknowledges.
- Escalation stops.
- Page shows Rui and acknowledgement time.

Saturday 14:00–18:00:

- Mei primary through override.
- Rui secondary from shift.
- Event pages Mei, then Rui.
- At 18:00, override expires. Ana returns.

### 5.5 Page states

Use three page states:

- **Triggered:** page exists and is not acknowledged or resolved.
- **Acknowledged:** named person has taken ownership.
- **Resolved:** source resolved or user resolved.

Delivery and escalation are recorded as separate facts, not page states.

Rules:

- Acknowledging stops escalation.
- Any workspace member may acknowledge.
- Acknowledgement records actor, time, and surface.
- Acknowledgement while resolved does not reopen.
- Resolve records actor when manual.
- Source resolve remains idempotent.
- Page history keeps every event and fired step.

### 5.6 Awareness

When paged, responder needs:

- Source.
- Severity.
- Title.
- Optional summary.
- Current step.
- Primary and secondary.
- Time to next escalation.
- Acknowledgement action.

After acknowledgement, team needs to see:

- Who acknowledged.
- When.
- What they acknowledged.

Notification recipients and audit visibility are defined in
[§6](#6-acknowledgement-awareness-and-audit).

### 5.7 Page creation

A page is created when:

- Event action is open.
- Source is enabled.
- Route action is page.
- Event is not duplicate.
- Alert is not already open.

A page is not created when:

- Source is disabled.
- Event is invalid.
- Event is duplicate.
- Route says do not page.
- Alert already has an open page.
- Source instance cannot be authenticated.

### 5.8 Resolve and reopen

- Source resolve closes matching page.
- Manual resolve records actor.
- A known alert may reopen after resolve as a new page occurrence.
- Repeated resolve does not change a resolved page.
- Source update after resolve does not reopen automatically.

### 5.9 Active-page boundary rules

Locked for MVP:

- Resolve active shift and override at the moment each step fires.
- Store the paged person as an immutable step snapshot.
- Shift handoff does not automatically page or reassign an active page.
- Override start does not automatically page or reassign an active page.
- Override expiry does not automatically page or reassign an active page.
- The next escalation step uses the roster active at that step's fire time.
- No active shift at step time records an uncovered step, pages nobody, and
  leaves the page open.
- New coverage does not automatically page an existing open page.
- Manual page handoff is deferred beyond MVP.

Example:

- 08:58: Ana paged as primary.
- 09:00: shift handoff.
- 09:03: no acknowledgement. The secondary active at 09:03 is paged.
- Ana remains recorded as the first recipient.
- The new shift owns the next step, not the fired step.

If a source severity update is allowed during an active page, the provisional
rule remains: record the change and do not reroute or restart escalation.

### 5.10 Acceptance scenarios

1. Critical event pages primary.
2. No acknowledgement after delay pages secondary.
3. Acknowledgement before delay prevents secondary page.
4. Acknowledgement stops further escalation.
5. Two concurrent acknowledgements produce one recorded actor.
6. Source resolve closes page.
7. Manual resolve records actor.
8. Reopen after resolve creates new page.
9. Duplicate open does not create second page.
10. Update does not create second page.
11. Page history shows source, severity, steps, deliveries, and acknowledgement.
12. Restart during escalation resumes from persisted state.
13. Handoff between steps pages the secondary active at step fire time.
14. Override start during unacknowledged page does not automatically repage.
15. Override expiry during unacknowledged page does not automatically repage.
16. No active shift at step records uncovered without sending a page.
17. Acknowledgement after resolve does not reopen or overwrite the resolved page.

---

## 6. Acknowledgement awareness and audit

**Status:** Acknowledgement rules locked

### 6.1 Purpose

Close the remaining questions after acknowledgement:

- Who learns that a page was acknowledged?
- Which notification priority is used?
- What appears on the page timeline?
- What is written to the audit log?
- How do duplicate or concurrent acknowledgements behave?

Push remains the only paging channel in the MVP.

### 6.2 Locked behaviour

- Any workspace member may acknowledge a triggered page.
- Acknowledgement stops future escalation.
- Page records actor, time, and surface.
- Page states remain triggered, acknowledged, resolved.
- Resolve may happen while triggered or acknowledged.
- Resolve keeps the acknowledgement actor when one exists.
- Acknowledgement after resolve is a no-op.
- Concurrent acknowledgement and resolve produce one final state.
- Acknowledgement does not resolve the page.
- Reopen after resolve creates a new page occurrence.

### 6.3 Notification rule

Send a normal-priority acknowledgement update only to responders who were
successfully paged on that page and are not the acknowledging user.

A responder counts as successfully paged when:

- They were the target of a fired escalation step.
- At least one page delivery to them was accepted as sent or delivered.

A responder whose every delivery failed is not notified about the
acknowledgement.

This means:

| Situation | Acknowledgement push |
| --- | --- |
| Primary acknowledges before secondary paged | None |
| Secondary acknowledges after being paged | Normal push to primary |
| Primary acknowledges after secondary paged | Normal push to secondary |
| Both responders paged; one acknowledges | Normal push to the other |
| Other workspace member acknowledges | All successfully paged responders |
| No responder was successfully paged | None |
| Repeated acknowledgement | None |
| Acknowledgement after resolve | None |
| Ack fails authentication | None; acknowledgement is not recorded |

Rules:

- Exclude the acknowledging user across all of their devices.
- Do not notify people who were not paged.
- Do not notify unpaged workspace members.
- Do not notify a person whose step never fired.
- Send once per successful acknowledgement.
- Concurrent acknowledgements send only the winner's update.
- Ack-update failure never reopens escalation.

### 6.4 Notification priority

Acknowledgement notifications are informational.

- Normal push priority.
- No DND bypass.
- No Critical Alerts requirement.
- Do not reuse the paging channel urgency.
- Failure to deliver an acknowledgement update does not reopen the page.

Page delivery warnings remain in the page history if the update fails.

### 6.5 Notification content

Minimum content:

- Acknowledged actor.
- Page title.
- Acknowledgement time.
- Link to page.

Do not put sensitive event payload details into the lock-screen notification.

Long titles truncate. Full context stays behind authentication.

### 6.6 Page timeline visibility

All workspace members who can view on-call pages see:

- Page state.
- Person paged for each step.
- Active shift and override.
- Who acknowledged.
- Acknowledgement time.
- Acknowledgement surface.
- Source and severity.
- Delivery summary.
- Slack mirror state when a channel is configured.

Every workspace member sees the delivery success/failure summary without raw
provider diagnostics, and full detail for their own devices. Provider-level
diagnostics are not shown in the MVP.

The current on-call roster may differ from the roster that received the page.
Show both without implying the current roster was paged.

### 6.7 Audit visibility

The MVP has no role-gated audit.

The page timeline is visible to every workspace member. It records page created,
step fired and target, delivery summary, acknowledgement actor, time and surface,
resolve, and reopen.

Configuration audit is kept for support but is not surfaced in the MVP. It becomes
role-gated with future permissions. Raw payloads are not displayed in the MVP.

#### Visibility matrix (MVP)

| Data | Every member |
| --- | --- |
| Page state and timeline | Yes |
| Ack actor and time | Yes |
| Step recipients | Yes |
| Delivery summary | Yes |
| Own device delivery detail | Yes |
| Provider diagnostics | No |
| Raw event payload | No |
| Source secret | Only at creation or rotation |
| Slack mirror timeline | Yes. Read-only copy of the same facts |
| Slack mirror delivery error | Warning only, never a delivery failure |
| Configuration audit view | Deferred |

#### Page timeline audit

The page timeline (`on_call_page_event`) mirrors `incident_event`:

- **Append-only rows.** `on_call_page_event` holds `id` (autoincrement so audit
  `entityId` is never reused after retention deletes), `page_id` (FK cascade),
  `kind`, `surface`/source, actor (`actor_user_id` nullable + source/source_ref),
  typed `payload`, and `created_at`, indexed on `(page_id, created_at, id)`.
  Rows are never updated; deletion is only the batched retention purge (no
  per-row audit) or page cascade deletion. Step snapshot, delivery attempt and
  outbox rows are bookkeeping and are not audited individually.
- **Single writer.** `appendOnCallPageEvent(tx, ctx, args)` in
  `packages/services/src/on-call/internal.ts` is the only insert path. It writes
  the row and, on the same transaction, calls `emitAudit`:
  ```ts
  await emitAudit(tx, ctx, {
    action: "on_call_page_event.create",
    entityType: "on_call_page_event",
    entityId: event.id,
    after: event,
    metadata: { pageId: args.pageId, kind: args.kind },
  });
  ```
- **Audit catalog has create only for `on_call_page_event`.** No update/delete
  variants exist; `optionalMetadata: true` covers `{ pageId, kind }`.
- **Parent page transitions audit too.** Following the incident pattern,
  `on_call_page` has audit actions `create` and `update` (page created by
  system/webhook; step fired, ack, resolve, reopen, severity update are
  `update` with `before`/`after`). A transition emits `on_call_page.update` and
  appends the timeline event (`on_call_page_event.create`). A duplicate timer,
  retry, or ack/resolve no-op writes neither row. No page delete in MVP; if
  added, emit `on_call_page.delete` and bulk-delete events without per-event
  delete audit (as `deleteIncident` does).
- **Reads stay separate.** The page timeline is read from `on_call_page_event`
  by services verbs and is visible to every workspace member per the matrix
  above. The audit log is read through the audit-log read path/scope/window; it
  is not rendered as the timeline and is not surfaced in the dashboard in the
  MVP. Audit rows outlive page events (180 days vs 90 days).
- **Payload allowlist.** `payload` is small typed metadata only: ids, step
  positions, target user id, actor/ack surface, outcome codes, counts, warning
  reasons. Never raw event payload, source/previous secret, phone number, push
  token, or provider diagnostics. Secrets/phone/push tokens are redacted in
  audit snapshots and absent from timeline payloads.

#### Audit catalog and root-doc handoff

Proposed catalog entities/verbs for on-call (all append-only timeline entries
and internal configuration are in `docs/EVENTS.md` **"Audited entities without
events"**; no on-call customer webhook event family exists in the MVP):

| Audit entity | Verbs | Redacted fields | Notes |
| --- | --- | --- | --- |
| `on_call_page` | `create`, `update` | | lifecycle transitions; no delete in MVP |
| `on_call_page_event` | `create` | | append-only timeline |
| `on_call_schedule` | `create`, `update` | | one schedule per workspace |
| `on_call_shift_series` | `create`, `update`, `delete` | | recurrence series edits |
| `on_call_shift` | `create`, `update`, `delete` | | dated shifts, exceptions, cancel |
| `on_call_override` | `create`, `delete` | | `delete` is member cancel; self-removal creates an override; expiry is passive (no delete/audit row) |
| `on_call_event_source` | `create`, `update` | `secret`, `previousSecret` | disable/rotate are `update`; route/mapping changes audited; add `delete` only if a delete-source action is added |
| `on_call_slack_mirror` | `create`, `update` | | connect, disconnect-as-disable, reconnect are `update`; add `delete` only if a mirror-delete action is added |
| `on_call_device` / `on_call_contact` (mobile/voice) | define when built | `phone`, push token if stored | mobile in MVP, close with build |
| `on_call_retention` | `create` | | one system row per purge run (run id) with per-class counts |

Documentation scope for this plan update is only `apps/on-call/docs/plans/`.
The implementation PR must add the corresponding rows/columns to root
`docs/AUDIT_LOGS.md` and `docs/EVENTS.md` (outside this plan folder) or
`pnpm check:audit-logs` / `pnpm check:events` will fail; the tables above are the
verbatim handoff content. Inbound provider event persistence/dedupe/counter and
delivery/outbox writes get the documented inline lint reason under
`openstatus/services-mutation-guards` and a row in the root "Mutations without
an audit row" list when those docs are updated.

#### Audit acceptance scenarios

1. Acknowledge emits `on_call_page.update` and `on_call_page_event.create` in one
   transaction; duplicate ack/resolve writes neither.
2. Step fired/unreachable/terminal delivery failure appends a page event and its
   `on_call_page_event.create` audit row with system actor.
3. Inbound accepted delivery, duplicate, parse failure, auth failure and push
   attempt write no audit row; source create/update/rotate does.
4. Rotating a source secret redacts `secret`/`previousSecret` while
   `changed_fields` shows the rotation.
5. Retention purge deletes page events older than 90 days without per-row delete
   audits, writes one `on_call_retention.create` system row, and leaves audit
   rows through 180 days.
6. Page event payloads contain no raw payload, secret, phone number, push token,
   or provider diagnostics.

Responder is an assignment. In the MVP every workspace member may configure the
schedule, acknowledge, resolve, and view the page timeline.

### 6.8 Idempotency

- Repeated acknowledgement returns the existing result.
- No duplicate acknowledgement notification.
- Repeated resolve returns the existing result.
- Acknowledge and resolve race leaves one final state.
- Notification retry must not create another page event.

### 6.9 Delivery failure

If acknowledgement update does not reach a paged responder:

- Page remains acknowledged.
- Failure appears in delivery history.
- Do not retry as a paging event.
- Do not reopen escalation.
- Support can inspect delivery state.

### 6.10 Product acceptance scenarios

1. Primary acknowledges before delay. Secondary receives no acknowledgement push.
2. Primary fails to acknowledge. Secondary is paged and acknowledges. Primary
   receives a normal acknowledgement update.
3. Secondary is paged. Primary acknowledges from dashboard. Secondary receives a
   normal acknowledgement update.
4. Non-responder acknowledges. All paged responders receive a normal update.
5. Acknowledgement update does not bypass DND.
6. Two acknowledgements produce one actor and one update.
7. Acknowledgement after source resolve is a no-op.
8. Page timeline shows actor, time, and surface.
9. Audit log shows acknowledgement after page resolve.
10. Current roster mismatch is visible without changing page history.

### 6.11 Deferred options

Not in MVP:

- Acknowledgement push to unpaged members.
- Unpaged-member digest.
- Per-user acknowledgement notification settings.
- Hiding page title from lock screen.
- Delegated source-owner role.
- Role-based permissions and on-call API scopes.
- Audit export.
- Acknowledging or resolving from Slack.
- One Slack channel per page.
- Voice wake-up fallback. Beta scope, not MVP.

Resolved:

- Audit retention is 180 days; raw payload is never stored or displayed;
  plan-level variation for raw payload access is post-MVP. See
  [§12](#12-retention-and-failure-handling) and
  [§15.2](#152-open-decisions).

---

## 7. Mobile and push

**Status:** In MVP. Platform and third-party setup (Apple/Firebase/Expo
accounts, devices, partners) is handled while building the app; open build
questions are in [§16.3](#163-mobile-app-tbd-questions).

### 7.1 Purpose

The mobile app exists to wake a responder and let them acknowledge without
opening the app.

Push is the only paging channel in the MVP. There is no email, Slack, SMS, or
voice fallback.

### 7.2 Required capabilities

- Sign in through the dashboard browser handoff.
- Store the device token in SecureStore.
- Register device.
- Refresh or revoke device registration.
- Request notification permission.
- Request Android Do Not Disturb access.
- Report permission and DND state.
- Receive test page.
- Receive real page.
- Show source, severity, title, summary, and escalation state.
- Acknowledge from notification.
- Acknowledge inside app.
- Open page detail from notification.
- Show current device readiness.

### 7.3 Onboarding

1. Sign in with workspace account.
2. Explain that this device will receive pages.
3. Request notification permission.
4. Request Android DND access when applicable.
5. Show granted or denied state in words.
6. Send test page.
7. Require acknowledgement of test page.
8. Complete setup only after successful test.

Denied permission must be visible. It must never be reported as ready.

### 7.4 Do Not Disturb

#### iOS

- Apply for Critical Alerts entitlement immediately.
- Use Time Sensitive notifications while approval is pending.
- Show the current ceiling honestly.

#### Android

- Use a dedicated high-importance notification channel.
- Request Do Not Disturb access explicitly.
- Detect granted state.
- Show missing access on device and responder views.

No promise the platform cannot keep.

### 7.5 Acknowledgement

Notification action must:

- Identify page and device.
- Authenticate.
- Be idempotent.
- Record actor and surface.
- Stop escalation.
- Show success or failure clearly.

Edge cases:

- Session expired.
- Device token revoked.
- Page already acknowledged.
- Page already resolved.
- Network unavailable.
- Notification opened after resolution.

Acknowledgement must not appear successful until server confirms it, unless an
explicit queued state is shown.

### 7.6 Device state

Each device reports:

- User.
- Platform.
- Push token.
- Notification permission.
- DND access.
- Last seen.
- Revoked state.
- Derived readiness level.
- Last successful delivery.

Readiness levels and their thresholds are defined in
[§8](#8-device-readiness). Registration alone is never Ready.

### 7.7 Delivery visibility

- Delivery attempt and status must be recorded.
- Failed delivery must be visible in page history.
- Unreachable responder must be visible before an incident when possible.
- Transient push errors retry three times within 30 seconds.
- A terminal failure for every device of a step escalates immediately.
- Accepted delivery without acknowledgement keeps the normal delay.
- Push receipt failure triggers escalation, not silent retry forever.

### 7.8 External dependencies

- Apple Developer team.
- Bundle identifier.
- Critical Alerts entitlement request.
- APNs key.
- Firebase project and FCM service account.
- Expo/EAS project.
- Expo access token.
- TestFlight and Play internal testing accounts.
- At least one physical Android and one physical iPhone.

Start external work before server implementation.

### 7.9 Open decisions

See [§16.3](#163-mobile-app-tbd-questions) for the capability set, device count,
offline ack queue, Android full-screen intent, and iOS ceiling questions; these
close while building the mobile app.

### 7.10 Acceptance scenarios

1. New user signs in through the dashboard handoff and registers device.
2. Missing notification permission is visible.
3. Missing Android DND access is visible.
4. Test page reaches device.
5. Test page can be acknowledged from notification.
6. Real page opens page detail on tap.
7. Acknowledgement from notification stops escalation.
8. Duplicate taps record one actor.
9. Revoked device cannot receive or acknowledge.
10. Page wakes iPhone with Focus or DND enabled using approved level.
11. Page wakes Android with DND enabled after granted access.
12. Delivery failure appears in page history.

---

## 8. Device readiness

### 8.1 Decision

Readiness answers one question: can this person receive a page on a device right
now?

It is computed live from device rows, permission state, token state, and delivery
history. It is never stored as a boolean on the user or the shift.

Readiness is a warning and a routing fact. It is not a permission and it does not
rewrite a shift.

### 8.2 Readiness levels

| Level | Meaning |
| --- | --- |
| Ready | At least one device registered, notification permission granted, required platform DND access granted, token accepted by the provider, and one test page delivered and acknowledged |
| Limited | Device registered but the DND bypass is incomplete, or iOS is on Time Sensitive only |
| Unreachable | No device, notification permission denied, token rejected, or every recent delivery failed |
| Unknown | Device has not reported state within the stale threshold |

A user with several devices is Ready when any one device is Ready.

Registration alone is never Ready.

### 8.3 Confirmed thresholds

- Stale threshold: 30 days without a device state report.
- Transient push errors retry three times within 30 seconds.
- After the retry window, the delivery is terminal.
- A terminal failure for every device of a step escalates immediately.
- Source activation is blocked when the workspace has zero Ready devices.
- iOS Limited readiness is accepted for the beta.

### 8.4 Schedule rules

1. A responder must be a workspace member.
2. Primary and secondary must be different people.
3. Saving a shift with a Limited, Unreachable, or Unknown responder shows a
   warning.
4. Saving with an unready responder requires explicit confirmation.
5. The confirmation is recorded with a readiness snapshot.
6. The calendar shows a readiness badge for each responder.
7. The overview shows coverage risk for the current shift.
8. Readiness never edits, blocks, or silently rewrites the shift itself.

A user without a device may still be placed on a shift. The product warns; it
does not decide staffing for the team.

### 8.5 Escalation rules

1. A step resolves the current roster at fire time.
2. If the target has no reachable device, record an unreachable step and escalate
   to the next step immediately.
3. Do not wait the five-minute acknowledgement delay for a device that cannot
   receive anything.
4. Transient errors retry three times within 30 seconds.
5. Accepted delivery without acknowledgement keeps the normal five-minute delay.
6. A terminal failure for every device of a step counts as no acknowledgement.
7. If no secondary exists, keep the page open with a visible unreachable warning.
8. Device changes affect the next step only. Fired steps stay immutable.
9. No fallback channel exists in the MVP. The beta voice call retries the same
   step after its push attempts are terminal; it is not a new step.

### 8.6 Source activation

- Blocked when the workspace has zero Ready devices.
- Allowed with at least one Ready device in the workspace.
- Warns when an upcoming shift has an unready responder.
- Warning does not block activation.

### 8.7 Visibility

| Surface | Shows |
| --- | --- |
| Mobile onboarding | Permission state, DND state, test result, readiness level in words |
| Device settings | Last successful delivery, token state, revoke action |
| Dashboard overview | Current shift readiness and unready responder names |
| Shift calendar | Readiness badge per responder |
| Page timeline | Unreachable step, retry attempts, terminal failure, escalation reason |

Readiness snapshots at shift save and source activation are stored for support
(§8.4 #5, §8.6); a configuration audit view is not surfaced in the MVP (§6.7).

### 8.8 Push-only limit

Readiness cannot guarantee a wake-up. A phone may be off, offline, or out of
battery.

State this in the product. Page detail shows delivery attempts, not assumed
receipt.

This limit applies to paging only. The Slack mirror is an audit copy and never
counts as a delivered page. The beta voice fallback is a second wake-up attempt,
not a substitute for a Ready device.

### 8.9 Acceptance scenarios

1. Save shift with ready responders. No warning.
2. Save shift with a responder who has no device. Warning plus confirm.
3. Confirmed save records a readiness snapshot.
4. Calendar shows a badge for each responder.
5. Primary has no device. Step is recorded unreachable and secondary is paged
   immediately.
6. Primary delivery fails terminally. Secondary is paged before five minutes.
7. Primary delivery is accepted but unacknowledged. Five-minute delay applies.
8. Transient error retries three times, then escalates.
9. Device revoked mid-shift. Next step uses the new state; fired step unchanged.
10. No secondary and no reachable primary. Page stays open with a visible warning.
11. Source activation blocked with zero Ready devices.
12. Source activation succeeds with one Ready device.
13. iOS with Time Sensitive only shows Limited, not Ready.
14. Android without DND access shows Limited, not Ready.
15. Device stale beyond 30 days shows Unknown, not Ready.
16. Registration without notification permission never shows Ready.

### 8.10 Deferred

- Readiness-based shift blocking.
- Automatic replacement responder suggestion.
- Per-device paging preference.
- Readiness history graph.
- Secondary fallback when no device is reachable.

---

## 9. Identity and access

### 9.1 Decision summary

- Auth.js v5 (`next-auth` 5 beta) in `apps/dashboard` is the only identity
  source for workspace members.
- On-call is built inside the dashboard: its pages use the dashboard session and
  tRPC; there is no on-call token and no service-to-service HMAC call.
- `apps/status-page` runs a separate Auth.js instance for status-page viewers;
  viewers are never workspace members and never reach on-call.
- Mobile sign-in uses a dashboard browser handoff and receives an opaque device
  token; build questions are in [§16.3](#163-mobile-app-tbd-questions).
- Device token lifetime is 90 days, sliding on use.
- One device token is bound to one user, one workspace, and one device.
- Mobile capability set is parked with the mobile questions.

### 9.2 Identity source

- Users, accounts, and workspace membership stay in the current tables.
- Dashboard providers stay unchanged: GitHub, Google, OIDC SSO when configured,
  WorkOS SSO when configured, and Resend magic link. Mobile handoff reuses them;
  no new provider or OAuth client is added for on-call.
- Auth.js v5 (`next-auth` 5 beta) is the version in the repo; its `auth()` helper
  is the cached server session lookup and the Drizzle adapter owns the session
  tables.
- No second user store. No password login.
- On-call tables live in `packages/db` and share the single migration history.
- Membership-only gate: on-call never reads `usersToWorkspaces.role`. Dashboard
  requests are already scoped by `protectedProcedure`'s active workspace
  resolution; device-token routes use an existence-only
  `isWorkspaceMember(db, userId, workspaceId)` helper in
  `@openstatus/services/member`.
- On-call never sees a separate auth cookie because it runs in the dashboard;
  `apps/status-page` viewer auth is separate and out of scope.

### 9.3 Dashboard access

- Dashboard pages and tRPC keep using the Auth.js v5 session (`auth()`).
- `protectedProcedure` (`enforceUserIsAuthed` in `packages/api/src/trpc.ts`)
  resolves `session.user.id` and the `workspace-slug` cookie through
  `resolveActiveWorkspace`; `ctx.user`, `ctx.workspace`, and `ctx.workspaces` are
  on every procedure context. A stale or forged cookie only selects among the
  user's memberships and grants nothing.
- The workspace comes from `ctx.workspace`, never from request body/input.
- The browser holds no on-call token. Dashboard session lifetime stays at the
  Auth.js default.
- `apps/server` is not in the path. This closes the open question in
  `apps/on-call/docs/TECH.md`.
- Role column: no on-call branch reads it. `workspace-slug` resolution checks
  membership via `usersToWorkspaces` rows.

### 9.4 Mobile sign-in handoff

**Status:** In MVP; routes live in dashboard API route handlers. Build questions
are in [§16.3](#163-mobile-app-tbd-questions).

1. App opens the system browser to the dashboard sign-in page with a native
   redirect.
2. User signs in with an existing provider.
3. Dashboard mints a one-time code bound to user, workspace, and redirect.
4. Dashboard redirects to `openstatus-oncall://auth?code=...`.
5. App sends the code and device metadata to a dashboard API route handler.
6. The route validates the code through services, issues a device token, and
   stores only its hash.
7. App stores the token in SecureStore.

Code rules:

- Single use.
- 60-second lifetime.
- Hashed at rest.
- Bound to the redirect scheme.
- Bound to the user and workspace at issue time.
- Rejected if already used or expired.

This reuses every existing identity provider, including SSO and WorkOS. No new
OAuth client and no API-key scope.

### 9.5 Device token

| Property | Rule |
| --- | --- |
| Format | Opaque random string, not a JWT |
| Storage | Hashed in database, plaintext only on device |
| Lifetime | 90 days, sliding on use |
| Scope | Dashboard on-call API routes for one user, one workspace, one device |
| Transport | `Authorization: Bearer` |
| Revocation | Immediate on device revoke or sign-out |
| Rotation | New token on refresh, old token invalidated |
| Logging | Never logged, never placed in a push payload |

### 9.6 Notification acknowledgement

- Notification action uses the stored device token.
- Server confirms before the app shows success.
- Expired or revoked token opens the app at sign-in with the page id preserved.
- No optimistic success and no offline queue in MVP.
- Duplicate taps stay idempotent.

### 9.7 Workspace binding

- Device token is bound to one workspace at issue time.
- App shows the workspace name on the device screen.
- Switching workspaces in MVP means signing in again.
- Multi-workspace selection is deferred.

### 9.8 Revocation and failure

| Case | Behaviour |
| --- | --- |
| User signs out | Token revoked server-side and removed from SecureStore |
| Device revoked from dashboard | Next request returns 401; app clears session |
| Token expired | App starts sign-in handoff; page action resumes after |
| Code reused or expired | Sign-in fails with a clear message |
| Code for another redirect | Rejected |
| User removed from workspace | Token invalid on next request |
| Token leaked | Revocation is immediate; plaintext is not recoverable from storage |

### 9.9 Open decision: mobile capability set

In MVP; the option table and all four sub-questions are in
[§16.3](#163-mobile-app-tbd-questions) and close while building the app.

### 9.10 Acceptance scenarios

1. Dashboard sign-in works unchanged.
2. Browser never receives an on-call token.
3. Dashboard loads the current roster through a protectedProcedure whose
   active workspace is resolved from the session and `workspace-slug` cookie.
4. Mobile handoff completes and stores a device token.
5. One-time code cannot be reused.
6. Expired code is rejected.
7. Device token reads pages and acknowledges.
8. Device token cannot create a shift or source under option A.
9. Revoked device gets 401 and returns to sign-in.
10. Removed member loses access on next request.
11. Acknowledgement from notification records actor and surface.
12. Token refresh invalidates the previous token.
13. A forged `workspace-slug` cookie selects only among the user's memberships
    and never grants access to another workspace.

### 9.11 Deferred

- Multi-workspace selection on one device.
- Refresh tokens separate from the device token.
- Passkeys or biometric re-authentication.
- Shared devices.
- On-call API keys.
- Mobile configuration surfaces.

---

## 10. Dashboard

### 10.1 Priority

Dashboard is lower priority than receiving and acknowledging pages, but setup
cannot be done without it.

First dashboard job: let a member configure a shift and event source. Second job:
let the team see and acknowledge live pages.

### 10.2 Screens

Detailed screen inventory, routes, flows and state catalog for UI design:
[`UI-FLOW.md`](./UI-FLOW.md).

#### 10.2.1 Overview — `/on-call`

Answers:

- Who is primary now?
- Who is secondary now?
- Is any active override in effect?
- Are there open pages?
- Is coverage or device readiness incomplete?

Shows:

- Current primary.
- Current secondary.
- Shift end time.
- Device readiness and DND state.
- Active override sentence.
- Open pages with acknowledge action.
- Warnings for gaps, missing secondary, and unreachable responders.

#### 10.2.2 Shift calendar

- All times display in the viewer's current timezone with the zone labeled;
  the shift editor labels inputs in the schedule anchor with a live viewer-local
  preview.
- Four-week calendar.
- Week and list display.
- Primary and secondary per shift.
- Override and exception markers.
- Readiness badge per responder.
- Unready responder warning and confirmed save.
- Gap and overlap warnings.
- Create one-time shift.
- Create recurring shift series.
- Edit this shift, this and future, entire series.
- Cancel occurrence.
- Duplicate shift or week.

#### 10.2.3 Event sources

- Source list with status and last event.
- Create Generic Webhook source.
- Show endpoint and signing secret once.
- Send sample event.
- Preview parsed action, alert identity, severity, title, and summary.
- Map fields.
- Map provider severity values.
- Configure severity routes and default route.
- Send test page.
- Activate or disable.
- Block activation when the workspace has no Ready device.
- Rotate or revoke secret.
- View event and error log.

#### 10.2.4 Page list

- Open pages first.
- Resolved pages after.
- Each row shows severity, title, source, primary, age, and state.
- Acknowledge action available on live row.

#### 10.2.5 Page detail

- Source and alert identity.
- Severity.
- Title and summary.
- Timeline: event received, page created, primary paged, secondary paged,
  delivery failures, acknowledgement, resolve.
- Current primary and secondary.
- Active override.
- Acknowledge and resolve actions.
- Who acknowledged and when.
- Delivery and receipt state.
- Unreachable step and escalation reason.

#### 10.2.6 Self-removal

- Request one to four hours.
- Check cover for whole window.
- Show covering responder.
- Block with explanation when cover is incomplete.
- Create override on success.
- Confirm cover and result before save.

#### 10.2.7 Slack mirror

- Reuse the workspace's existing Slack agent install; if it is not connected,
  start the existing Slack connect flow once. No second bot or reconnect if
  status-page subscriptions already connected it.
- Type or pick a channel; resolve it to a channel ID on save.
- Reject a channel the bot cannot post to, and reject archived channels.
- Send a test message.
- Show channel name, connected state, and last successful mirror.
- Show "needs reconnect" when the install is revoked or scopes are missing.
- Disable the mirror without losing the page timeline.

### 10.3 Out of scope

- OpenStatus monitor attachment.
- Team routing rules.
- Cross-source correlation.
- Multiple schedules.
- Provider-specific integration setup.
- Billing.
- Full incident management.
- Slack card actions and per-page channels.

### 10.4 Required states

Every screen needs:

- Loading.
- Empty.
- Error.
- Session expired.
- Coverage gap.
- Missing secondary.
- Missing device.
- Limited readiness.
- Unreachable responder.
- DND not granted.
- No source configured.
- Disabled source.
- Failed event parse.
- Duplicate event.
- Active override.
- Resolved page.

### 10.5 Acceptance scenarios

1. A member creates one-time shift.
2. A member creates recurring shift.
3. Calendar shows four weeks and exceptions.
4. A member creates webhook source and previews sample.
5. A member configures severity route.
6. A member sends test page and sees success.
7. Overview shows current primary and secondary.
8. Open page can be acknowledged from row.
9. Page detail shows actor and time.
10. Self-removal blocked when cover is partial.
11. Self-removal succeeds with full cover.
12. Coverage and device warnings are visible before an incident.
13. A member connects `#on-call` and a test message arrives.
14. A page appears in the channel, with thread replies for each lifecycle event.
15. Slack failure shows a warning and does not change page state.

---

## 11. Permissions (future scope)

**Status:** Deferred — not in MVP
**Revisit before:** Multiple teams, external source owners, public API, or an
enterprise security review

### 11.1 MVP access rule

The MVP uses workspace membership as the only on-call gate.

- Any workspace member may view and configure schedules, shifts, series,
  overrides, event sources, routes, and pages.
- Any workspace member may connect or disable the workspace Slack mirror.
- Any workspace member may acknowledge and resolve.
- No owner or admin branch exists inside the on-call product.
- No on-call API key scopes exist.
- Existing platform roles still exist elsewhere. The on-call MVP does not read
  them, including `usersToWorkspaces.role`; it checks membership only.

Two safeguards remain, and neither is role-based:

1. A source secret is shown only in the creation or rotation response. A stored
   secret is never returned to any user.
2. Raw event payloads are not displayed in the MVP. Only normalized fields and a
   failure reason are shown.

### 11.2 Why deferred

The MVP serves one team that already shares a workspace. Role gating adds setup
and test surface without changing the golden path.

Deferring permissions must not defer the two safeguards above. Every member can
configure sources, so a stored secret or raw payload viewer would widen access
to third-party data.

On-call API scopes, any new scope-group registration, and on-call exposure to
API keys/MCP/RPC are post-MVP planning. The MVP adds no new scope group and
keeps on-call dashboard-membership-only.

### 11.3 Proposed future model

Two axes:

- **Workspace role** gates configuration. Roles are `owner`, `admin`, and
  `member`.
- **Assignment** gates paging. Primary and secondary are assignments, not
  permission roles.

Owner would equal admin for on-call powers. Ownership only adds transfer of
ownership.

#### Configuration

| Action | Member | Admin | Owner |
| --- | --- | --- | --- |
| View overview, calendar, and shifts | Yes | Yes | Yes |
| Create, edit, delete shift | No | Yes | Yes |
| Create, edit, delete shift series | No | Yes | Yes |
| Create or cancel exception | No | Yes | Yes |
| Create or delete override for another person | No | Yes | Yes |
| Request self-removal for own assignment | Yes | Yes | Yes |
| Assign responders to a shift | No | Yes | Yes |
| Configure escalation policy | No | Yes | Yes |
| Configure severity route and mapping | No | Yes | Yes |

#### Event sources

| Action | Member | Admin | Owner | API key |
| --- | --- | --- | --- | --- |
| List sources | Yes | Yes | Yes | `oncall:read` |
| Create source | No | Yes | Yes | `oncall:write` |
| Disable or enable source | No | Yes | Yes | `oncall:write` |
| Delete source | No | Yes | Yes | No |
| Rotate or revoke secret | No | Yes | Yes | No |
| Send test page | No | Yes | Yes | `oncall:write` |
| View source event log | No | Yes | Yes | No |
| View raw payload | No | Yes | Yes | No |
| View mapping and routing config | Yes | Yes | Yes | `oncall:read` |

#### Pages

| Action | Member | Admin | Owner | API key |
| --- | --- | --- | --- | --- |
| View page list and detail | Yes | Yes | Yes | `oncall:read` |
| View actor, time, and surface | Yes | Yes | Yes | `oncall:read` |
| View delivery summary | Yes | Yes | Yes | `oncall:read` |
| View full delivery diagnostics | No | Yes | Yes | No |
| View own device delivery detail | Yes | Yes | Yes | N/A |
| Acknowledge triggered page | Yes | Yes | Yes | No |
| Manually resolve page | Yes | Yes | Yes | `oncall:write` |
| View timeline after resolve | Yes | Yes | Yes | `oncall:read` |

Acknowledgement would stay human-only. An API key could resolve, because source
resolve already resolves pages.

#### Audit and data

| Data | Member | Admin | Owner |
| --- | --- | --- | --- |
| Page timeline | Yes | Yes | Yes |
| Schedule and shift change audit | No | Yes | Yes |
| Override and self-removal audit | No | Yes | Yes |
| Source and secret rotation audit | No | Yes | Yes |
| Permission and membership audit | No | Yes | Yes |
| Raw payload | No | Yes | Yes |
| Audit export | No | Deferred | Deferred |

### 11.4 Proposed scopes

New group `oncall`, matching existing lowercase group names.

| Scope | Covers |
| --- | --- |
| `oncall:read` | `listShifts`, `getShift`, `listOverrides`, `listPages`, `getPage`, `listPageEvents`, `listEventSources`, `getEventSource` |
| `oncall:write` | `createShift`, `updateShift`, `deleteShift`, `createShiftSeries`, `updateShiftSeries`, `deleteShiftSeries`, `createOverride`, `deleteOverride`, `requestSelfRemoval`, `createEventSource`, `updateEventSource`, `deleteEventSource`, `sendTestPage`, `resolvePage` |

Blocked for every API key:

- Acknowledge page.
- Rotate or revoke source secret.
- Read raw payload.
- Read configuration audit.
- Delete event source.

Implementation when revived:

- Add `oncall:read` and `oncall:write` to the `Scope` union.
- Extend `matches-scope.ts`.
- Add the group to `SCOPES.md` and its verb tables.
- Regenerate the scope check with `pnpm check:scopes`.

### 11.5 Rules

1. Responder is an assignment, not a permission.
2. Owner equals admin for on-call powers.
3. A member cannot edit their own shift. They request self-removal instead.
4. Actor is always the authenticated user.
5. Non-member sees not found, not forbidden.
6. Admin reading a raw payload or rotating a secret is audited.
7. A deleted user keeps an immutable display-name snapshot in audit.
8. An API key write records the key name and the creating user where known.
9. Secret values appear only in the creation or rotation response.
10. Permission checks run before input parsing and before any database read.

### 11.6 Revisit triggers

- A second team needs its own schedule.
- A customer wants an API key that touches on-call only.
- A source is owned by someone outside the core team.
- An enterprise review asks for least privilege.
- Raw payload viewing is requested.

### 11.7 Deferred beyond this model

- Delegated source-owner role.
- Per-source permission grants.
- Audit export.
- Service-account identity for automated acknowledgement.

---

## 12. Retention and failure handling

**Status:** Locked — posture B (balanced)
**Owner:** Senior platform engineer; senior + security sign-off is a pre-beta gate

Retention durations, failure thresholds, and response codes are locked below.
The only remaining gate is senior platform engineer + security sign-off before
beta.

### 12.1 Data classes

| Class | Example | Sensitivity |
| --- | --- | --- |
| Raw webhook payload | Full provider JSON | Highest. May contain PII, hostnames, secrets. **Not stored in the MVP** |
| Normalized event (`on_call_source_event`) | Action, severity, title, summary, time | Medium |
| Parse failure record (`on_call_parse_failure`) | Reason, source, time, payload hash | Low, if no body is kept |
| Page, step, delivery history (`on_call_page_event` timeline + delivery rows) | Who was paged, when, delivery result | Medium. Names and times |
| Audit log | Configuration and page actions | Medium |
| Dedupe identity (per source) | Provider event id hash | Low |
| Device token | Hashed token, device metadata | High if leaked |
| Source signing secret | Current secret, previous secret, grace expiry | High. Credential |
| Slack mirror outbox | Channel ID, message timestamp, status; dead letters | Low |
| Verified phone number (beta) | E.164 number, verification time | High. PII and a call target |
| Deleted workspace | All of the above | Highest during the deletion window |

### 12.2 Retention policy (posture B — balanced)

| Data | Retention |
| --- | --- |
| Raw webhook payload | Never stored in MVP |
| Normalized event (`on_call_source_event`) | 90 days |
| Parse failure record (`on_call_parse_failure`) | 30 days (reason, source, time, payload hash; no body) |
| Page, step, delivery (`on_call_page_event` timeline included) | 90 days |
| Audit log | 180 days |
| Dedupe identity | 30 days |
| Revoked device token | 30 days |
| Slack mirror outbox (settled rows) | 30 days |
| Slack mirror dead letters | 90 days — explicit exception |
| Source signing secret | While source exists; previous secret cleared after 24 h grace expiry |
| Verified phone number (beta) | Kept while the member is in the workspace |
| Deleted workspace | 30 days |
| Backups | 30 days |

Posture B was chosen over A (minimal exposure, weak debugging/history) and C
(long history, higher cost and blast radius): it covers a full quarter and every
realistic sender retry window. Raw payload is never stored.

### 12.3 Locked baseline

- Raw payload is never stored and never displayed in the MVP.
- Every class has one purge rule and one owner.
- Per-plan retention stays out of the MVP.
- The 90-day dead-letter exception is stated in the partner data-processing
  agreement.
- Senior platform engineer + security sign-off is required before beta.

### 12.4 Invalid event taxonomy

| Case | Result | Stored | Page |
| --- | --- | --- | --- |
| Missing or bad auth credential (signature or header token) | 401 | Auth failure count | No |
| Sentry timestamp outside ±300 s | 401 | Replay count | No |
| Body over 1 MiB | 413 | Metadata only | No |
| Valid credential, bad JSON | 400 | Parse failure row | No |
| Valid JSON, missing required field | 400 | Parse failure row | No |
| Unknown event action | 400 | Parse failure row | No |
| Unknown severity | Accepted | Warning on event | Per fallback route |
| Resolve with no matching alert | Accepted | Unmatched record | No |
| Duplicate event id | 200 | None new | No second effect |
| Disabled source | 410 | Rejected count | No |
| Rate limit exceeded | 429 | Rate limit count | No |

### 12.5 Degraded source

Locked: five failures in ten minutes per source instance; auto-clear on the
next accepted event; in-product only in the MVP. A source becomes degraded after
repeated failures; detection is a `SCHEDULED_TASKS` periodic job.

### 12.6 Disabled source response

| Response | Meaning | Effect on sender |
| --- | --- | --- |
| 410 | Source gone or disabled | Sender should stop sending |

Locked: 410 for a disabled source, 401 for a bad credential. A disabled source is
not an authentication failure.

### 12.7 Purge mechanics

- `apps/workflows` `SCHEDULED_TASKS` runs `oncall-retention` daily,
  `oncall-token-expiry` daily, and `oncall-source-degraded` periodically; each
  task calls a `packages/services` on-call verb directly as
  `actor: { type: "system", job }`. No HMAC and no HTTP endpoint.
- Work in batches so one run cannot lock the database; idempotent by
  construction (delete by age and class).
- Overlapping runs are safe because workflows' scheduler can run tasks on both
  machines at once; no separate lease table is required.
- Every purge writes one `on_call_retention.create` system audit row with counts
  per class following `docs/AUDIT_LOGS.md` conventions.
- Health reports the last successful purge and rows removed; a failed purge is a
  health warning, not a silent log line.
- Support can count expired rows without deleting them (read verb).
- Slack mirror rows are `oncall.slack.mirror` rows in the shared generic
  `outbox`; workflows' `generic-outbox-retention` prunes the attached kind by
  `retentionDays = 30`; dead letters are the 90-day exception; messages already
  posted stay in Slack under Slack's retention.
- A verified phone number is deleted by the member-removal hook when the member
  leaves the workspace (same hook revokes their device tokens), not on a timer.
- Retention purge deletes `on_call_page_event` rows older than 90 days in
  batches without per-row delete audit; the audit rows remain through their
  180-day retention and purge writes one aggregate system audit row
  (`on_call_retention.create`) with counts per class.
- Inbound provider events (`on_call_source_event` 90 days,
  `on_call_parse_failure` 30 days) are purged as data classes; no per-delivery
  audit row is created. Source configuration mutations are audited with
  redacted secrets (§6.7, §4.10).

### 12.8 Security and compliance

- Raw payload is never stored in the MVP, so there is no stored payload to
  encrypt or expose.
- Source signing secrets are credentials: stored only for verification, never
  logged or returned past the create/rotate response; the previous secret is
  cleared after the 24 h grace.
- Retention applies to backups too: backup expiry window is 30 days.
- Workspace deletion starts a 30-day clock; state what survives and why.
- Legal hold is out of scope for the MVP.
- A partner data-processing agreement must state the chosen windows, including
  the 90-day dead-letter exception.
- A beta phone number is personal data: encrypted at rest, masked in every
  surface, never included in a push body, a Slack message, or a log line.

### 12.9 Resolved questions

| # | Question | Decision |
| --- | --- | --- |
| 1 | Which retention posture? | B — Balanced |
| 2 | Is raw payload stored at all? | Never in MVP |
| 3 | Does a parse failure keep any body? | None; reason and hash only |
| 4 | Degraded threshold and window? | 5 failures in 10 minutes per source instance |
| 5 | Does degraded clear automatically? | Next accepted event |
| 6 | Disabled source status code? | 410 |
| 7 | Per-plan retention override? | Post-MVP |
| 8 | Audit retention? | 180 days |
| 9 | Backup expiry window? | 30 days |
| 10 | Legal hold support? | Not in MVP |
| 11 | Who signs off? | Senior platform engineer + security before beta |

Additional locked points: source signing secret data class added; request body cap
1 MiB, title 512 chars, summary 2 KiB; Slack mirror outbox 30 days with 90-day
dead-letter exception.

### 12.10 Acceptance scenarios

1. Each data class disappears at its configured age.
2. Purge never deletes a row younger than its class window.
3. Purge audit row lists counts per class.
4. A failed purge appears in health.
5. Raw payload is absent when storage is disabled.
6. Parse failure keeps no body when configured that way.
7. Five failures in ten minutes mark a source degraded.
8. The next accepted event clears degraded.
9. Disabled source returns 410 and does not page.
10. Bad credential returns 401 and does not page.
11. Disabled source is not counted as an auth failure.
12. Workspace deletion removes rows inside the deletion window.
13. Support can count expired rows without deleting them.
14. Slack mirror outbox rows are purged at 30 days; messages already posted are
    unaffected, and dead letters follow the 90-day exception.
15. A verified phone number is removed when the member leaves the workspace.
16. A source's previous secret is rejected after the 24 h rotation grace.

### 12.11 Next step

Senior platform engineer + security sign-off before beta records approval of
this locked posture. On-call uses the existing dashboard + `apps/workflows`
infrastructure, so no hosting decision remains. Staffing and capacity are still
unassigned; work proceeds by dependency and evidence.

---

## 13. Delivery plan

### 13.1 Sequencing principle

Build one end-to-end path early. Expand after a real phone receives and
acknowledges a real event.

Do not wait for every screen, hardening task, or optional integration.

### 13.2 First vertical slice

```text
Member creates source -> sends sample -> event creates page ->
primary receives push -> primary acknowledges -> dashboard shows actor
```

This slice can use a temporary setup surface. It still needs real push to a real
phone.

### 13.3 Milestones

The dashboard is a first-class path, not an end-stage polish. Dashboard auth
and tRPC workspace resolution reuse the existing Auth.js v5 session/cookie
chain, and all async work runs in `apps/workflows`. Mobile external work is
handled while building the mobile app; the app is in MVP and M4/M5 follow M3.
Platform/third-party setup does not block the dashboard/services/workflows base.

#### M0-A — Decisions baseline (closed)

- Confirm acknowledgement notification and audit visibility rules.
- Confirm the Slack mirror is read-only, one channel per workspace, on the
  generic outbox with DB anchors and the shared Slack agent bot.
- Confirm voice fallback is beta scope.
- Record MVP access rule: workspace membership only. Permissions deferred.
- Record implementation: dashboard-only (`apps/dashboard` + `packages/api`
  tRPC + `packages/services` mutations + `packages/db` schema), async in
  `apps/workflows`; no separate deployable or HMAC API.
- Lock retention posture B (senior sign-off before beta).
- Record provider webhook auth modes for Datadog, Sentry, New Relic.

**Evidence:** decisions recorded in this plan.

#### M0-B — External starts (handled while building the mobile app)

- Mobile build checklist: Apple Developer team, Critical Alerts entitlement,
  APNs key, Firebase/FCM, Expo/EAS project + access token, TestFlight/Play
  accounts, physical Android/iPhone, partner recruitment and sample payloads.
- These are started and closed alongside M4/M5 while building the MVP mobile
  app; they do not block the dashboard/services/workflows base but gate beta
  evidence. See [§16.3](#163-mobile-app-tbd-questions).

#### M1 — Schedule calendar, dashboard shell, platform wiring

- On-call tables + migration in `packages/db` (including `on_call_page_event`).
- On-call services modules in `packages/services` and tRPC router in
  `packages/api` (dashboard `/api/trpc/lambda` + `protectedProcedure`).
- Audit catalog entries for schedule/shift/series/override/config entities and
  root-doc handoff list recorded in [§6.7](#67-audit-visibility).
- Outbox kind definitions and `apps/workflows` `oncall` lane skeleton.
- Dashboard shell and overview using existing session + workspace resolution.
- One-time shifts.
- Recurring shift series.
- Exceptions and edit scopes.
- Overlap and gap validation.
- Four-week preview.
- Overrides and self-removal cover check.

**Evidence:** a user defines four weeks of coverage and repeats it. Three-person
rotation is created through three explicit series. The overview reads the
current primary and secondary from real services through tRPC, not from a
fixture.

#### M2 — Webhook ingestion and source UI

- Source instance with identity, auth mode, and provider template (Datadog,
  Sentry, New Relic, Custom).
- Auth modes: Sentry hex HMAC of raw body (`Sentry-Hook-Signature`), static
  header token (`Authorization: Bearer`) for Datadog/New Relic, optional
  Standard Webhooks for scripted senders.
- Raw-body verification before JSON parse; 1 MiB body cap; replay/dedupe;
  payload-mapped event and alert identity; mapped field caps.
- Sample preview; provider test-notification setup path; copyable instructions.
- Field and severity mapping with provider templates.
- Event persistence in `packages/db`.
- Open, update, resolve lifecycle.
- Severity routes.
- Source setup screen, event list, and error log.
- Secret shown once; rotate action with 24 h grace.

**Evidence:** Datadog/Sentry/New Relic-shaped or custom events authenticate,
parse, map and route; duplicate and resolve behave correctly; rotation grace
works.

#### M3 — Escalation, acknowledgement, and page detail

- Create page from event.
- Page primary; push delivery + receipts via workflows outbox handler.
- Delay via durable `oncall.escalation` outbox row (`oncall` lane `pollMs`
  ~1000) + minute `oncall-escalation-sweep` safety task.
- Page secondary.
- Acknowledge from dashboard.
- Notify paged responders of acknowledgement using normal priority.
- Resolve from source or manually.
- Delivery, acknowledgement, and escalation history.
- Immutable step snapshots across shift and override boundaries.
- Restart safety (persisted due time, claim/lease, compare-and-set).
- Page list and page detail with the full timeline.
- `appendOnCallPageEvent` single writer: timeline row + `on_call_page_event.create`
  audit in the same transaction; page transition audits (`on_call_page.create/update`);
  inbound source events not audited.
- Readiness warnings and source activation gate on Ready devices.

**Evidence:** primary does not answer; secondary is paged; acknowledgement stops
escalation; paged responders see who acknowledged; page history distinguishes
paged roster from current roster. A member can run the whole path from the
dashboard, without the mobile app.

Platform/third-party setup (Apple/Firebase/Expo/EAS/TestFlight/Play, physical
devices, partners) is handled alongside M4/M5 while building the mobile app.

#### M4 — Mobile push

- Dashboard browser sign-in handoff with one-time code.
- Device token issuance, refresh, and revocation.
- SecureStore token storage.
- Device registration.
- Push delivery.
- Notification actions.
- Notification acknowledgement.
- Permission state.
- Readiness level displayed in words.
- Test page.

**Evidence:** real phone receives real event and acknowledges from lock screen.
The browser handoff issues a device token, and a revoked token returns to sign-in.

#### M5 — Do Not Disturb proof

- iOS Time Sensitive until Critical Alerts approved.
- Android high-importance channel and DND access.
- Permission troubleshooting.
- Device readiness shown in dashboard.
- Device state report and stale detection.

**Evidence:** iPhone and Android both alert with DND enabled to the approved
platform level. A stale or revoked device shows Unknown or Unreachable.

#### M6 — Self-service polish and Slack mirror

- Self-removal request flow in the dashboard.
- Readiness badges and unready save confirmation.
- Empty, loading, error, and session-expired states across screens.
- Coverage, missing-secondary, and unreachable-responder warnings.
- Slack mirror: reuse the workspace's existing Slack agent install (no second
  bot/reconnect), resolve name to ID, test message, generic
  `oncall.slack.mirror` outbox handler in workflows, root card update, thread
  replies, `needs_reconnect` on terminal errors.
- Shared `packages/slack` extraction (client + error classification + scopes),
  with `packages/subscriptions` refactored onto it; on-call card builder stays
  in services.
- `apps/workflows` `SCHEDULED_TASKS` calling services directly as system actor:
  retention purge, device-token expiry, source-degraded detection.

**Evidence:** a design partner configures a shift and source without support. An
unready responder produces a warning and a recorded confirmation. A real page
appears in one Slack channel with a thread for each lifecycle event, and killing
the Slack install does not change page state. An existing Slack subscription
install connects the mirror without reconnect.

#### M7 — Internal dogfood

- Run team schedule on the product.
- Weekly artificial page.
- One escalation drill.
- One DND drill per platform.
- One invalid payload drill.
- One delivery-failure drill.
- Fix setup friction before partners.

**Evidence:** two consecutive weeks without a missed internal test.

#### M8 — Design-partner beta

- Five partners onboarded.
- Real event sources configured.
- Weekly check-ins.
- Metrics instrumented.
- Support owner active.

**Evidence:** beta exit gates in [§14.9](#149-exit-gates).

#### M9 — Voice wake-up fallback (beta window)

Runs inside M8 once beta is stable. It does not gate beta entry and is not on
the critical path.

- `on_call_contact`: workspace-scoped E.164 number, verified by OTP or test call.
- Masked in every surface. Never in a push body, Slack message, or log line.
- `voice` delivery channel through Twilio Programmable Voice. No recording.
- Call fires only after the push attempts for that step are terminal, or after a
  short sub-delay with no acknowledgement. Never in parallel with push.
- The call is a wake-up channel, not an acknowledgement surface. Answering marks
  delivered; acknowledgement still happens in the app or dashboard.
- Onboarding step: add the calling number to Favorites, or enable Repeated
  Calls. The platform cannot add itself to the DND allow-list.
- Readiness shows whether the number is verified and the allow-list step is
  done. It never replaces the Ready push device gate.

**Evidence:** a phone with DND on, push silenced, still wakes its owner from a
voice call, and the acknowledgement is recorded with the correct surface.

### 13.4 Dependency order

```text
M0 -> M1 -> M2 -> M3 -> M4 -> M5 -> M6 -> M7 -> M8
```

M9 runs inside the M8 beta window.

Parallel work:

- Mobile project and entitlement from M0.
- Dashboard shell from M1, then built up in M2 and M3.
- Partner recruitment from M0.
- Security and retention review before M7.
- Slack mechanics extraction can start once M3 lands.

M5 can run alongside M3 and M4, but release waits for DND evidence. M9 never
blocks the beta gate. The Slack levels 2 and 3 in
[§2.7](#27-slack-audit-mirror) have no milestone until a partner asks.

### 13.5 Critical path

1. Schedule calendar and dashboard shell.
2. Generic webhook ingestion.
3. Escalation engine and page detail.
4. Push delivery.
5. DND proof.
6. Slack audit mirror.

External approval and physical devices are on the same path. Do not treat them
as end-stage polish.

The voice fallback and the Slack levels 2 and 3 are not on the critical path.

### 13.6 Quality gates per milestone

A milestone is complete only when:

- Demo evidence exists.
- Failure path is visible in product.
- Relevant acceptance scenarios pass.
- Audit history is correct.
- Docs match what was built.
- No launch-critical decision remains hidden.

### 13.7 Staffing

No delivery owners and no capacity are assigned.

The plan is ordered by dependency and evidence, not by dates. Do not publish a
timeline until a person and a capacity are named per track.

Tracks remain:

- Product and decisions.
- Server and ingestion.
- Mobile and entitlement.
- Dashboard.
- Platform and operations.
- Design partners and support.

When ownership exists, each milestone gets one owner, a capacity, and a date.
Until then, the next ready milestone is whatever its dependencies allow.

---

## 14. Design-partner beta

### 14.1 Partner profile

5 to 10 teams:

- 3 to 15 engineers.
- Production services.
- Existing monitoring system that can send webhooks.
- Real on-call pain.
- No dedicated reliability team.
- At least one part-time Android user.
- Able to commit responders to installing the app.

### 14.2 Recruitment pipeline

Target by first dogfood:

- 12 conversations.
- 8 teams interested.
- 5 committed.
- 3 real payload samples received.
- 1 Android-heavy team confirmed.

Every partner names:

- Primary contact.
- Engineering owner for setup.
- Responders.
- Devices and platforms.
- Monitoring sources.
- A test window for fire drills.

### 14.3 Commitment

Partner agrees to:

- Install app on every responder phone.
- Grant notification and DND permissions.
- Configure at least one real event source.
- Connect one Slack channel for the audit mirror.
- Run onboarding test page.
- Run one escalation and one DND drill.
- Report missed, late, duplicate, or false pages.
- Join a weekly 20-minute check-in for two weeks.
- In the voice beta: verify a phone number and add the calling number to
  Favorites or enable Repeated Calls.

### 14.4 Onboarding flow

1. Create workspace and schedule.
2. Add responders.
3. Install app on each phone.
4. Verify notifications and DND.
5. Confirm each responder shows Ready.
6. Create Generic Webhook source.
7. Send sample payload and confirm parsing.
8. Map severity and route.
9. Connect the Slack audit channel and send a test message.
10. Send test page.
11. Acknowledge test page.
12. Confirm the page appears in Slack with its thread.
13. Run a planned escalation drill.
14. Run one week of real coverage.

### 14.5 Fire drills

Before beta exit, each partner completes:

- Real source event opens page.
- Primary drains delay; secondary paged.
- Responder acknowledges from notification.
- Acknowledge actor shown on dashboard.
- Duplicate payload creates one page.
- Resolve closes correct page.
- DND-enabled phone alerts.
- Unreachable primary escalates immediately.
- Partial-cover self-removal blocked.
- Full-cover self-removal succeeds.
- Slack mirror shows the full page timeline.
- Breaking the Slack install leaves the page unaffected.
- In the voice beta: DND-on, push silenced, the call wakes the responder.

### 14.6 Metrics

Instrument from first partner:

- Source setup completion rate.
- Time to configure first source.
- Events accepted and rejected.
- Pages created per partner.
- Delivery success rate.
- Receipt failure rate.
- Time from event to first acknowledgement.
- Escalation rate.
- False-page rate.
- Responders without reachable devices.
- Shifts saved with an unready responder.
- Terminal delivery failures.
- Coverage gaps.
- Slack mirror delivery failures and reconnects.
- Partner willingness to continue.

Targets:

- Delivery success above 99 percent.
- No missed page caused by product.
- At least five partners complete a full week.
- At least one real incident handled end to end.

### 14.7 Support

During beta:

- Named support owner and escalation path.
- Response target for missed page.
- Access to delivery and event logs.
- Known fallback when push fails.
- Beta pause condition.
- Incident review after every missed page.
- Permission troubleshooting guide.
- App installation guide.

A missed page is a trust incident, not a normal support ticket.

### 14.8 Feedback loop

Weekly:

- What caused noise?
- Was setup confusing?
- Did page wake you?
- Was context enough?
- Did acknowledgement feel instant?
- What source integration is missing?
- What would make you stop using it?

Record requests. Do not add scope during beta without explicit cut.

### 14.9 Exit gates

- Five partners complete one week with working coverage.
- Delivery above 99 percent.
- No missed page caused by product.
- At least one real incident handled.
- Source setup works without engineering help.
- Android and iOS DND paths both validated.
- Slack mirror posted every lifecycle event of at least one real page.
- Support runbook exercised.
- Open decisions either closed or explicitly accepted.

### 14.10 Post-beta decision

Choose one:

- Continue to public beta.
- Run a longer private beta.
- Fix delivery reliability first.
- Expand source integrations first.
- Stop if missed pages remain caused by product.

---

## 15. Decisions and risks

### 15.1 Locked decisions

| Decision | Choice |
| --- | --- |
| Team model | One team, one schedule in MVP |
| Shift model | User-defined start, end, primary, secondary |
| Rotation order | No hidden order; user-authored shift series |
| Recurrence unit | One shift series at a time |
| Rotation blocks | Deferred |
| Primary escalation | Page immediately |
| Secondary escalation | Page after delay |
| Default delay | Five minutes |
| Critical severity route | Primary-then-secondary policy |
| Page roles | Primary and secondary only in MVP |
| Implementation | Dashboard-only: `apps/dashboard` + `packages/api` tRPC + `packages/services` mutations + `packages/db` schema; async in `apps/workflows` (`oncall` lane + `SCHEDULED_TASKS`); no separate deployable/HMAC API |
| Deployment | Existing dashboard + `apps/workflows` infrastructure; no new deployable |
| MVP source | Generic webhook event source with provider auth modes: Sentry hex HMAC of raw body (`Sentry-Hook-Signature`), static bearer header token for Datadog/New Relic, optional Standard Webhooks |
| Provider setup | Datadog / Sentry / New Relic templates are UI presets (auth instructions + suggested mapping + sample); no provider OAuth/SDK adapter |
| OpenStatus monitors | Excluded from MVP on-call |
| Source instances | Multiple per workspace |
| Cross-source correlation | Not in MVP |
| Paging channel | Native push only; Slack never pages |
| Slack mirror | Read-only audit; one workspace channel with threads; generic outbox kind `oncall.slack.mirror` (`deadlineSeconds: 300`, `retentionDays: 30`, backoff 5/60), DB anchors, handler in `apps/workflows` |
| Slack bot | One shared `slack-agent` install reused by subscriptions and on-call; channel stored by ID + team; no second bot/reconnect |
| Slack acknowledgement | Not in MVP; card designed for post-MVP buttons |
| Voice fallback | Beta window; delivery only, no DTMF acknowledgement |
| Timezones | One IANA schedule anchor for authoring, recurrence and DST; all times displayed in the viewer's current timezone with zone label; stored UTC; no per-user timezone; never affects routing or delay |
| Workspace role | Never read; membership is the only gate |
| Acknowledgement | Any workspace member |
| Actor visibility | Page records who acknowledged and when |
| Override scope | Replaces role for window, does not edit shift |
| Self-removal | Allowed only with entire-window cover |
| Golden path | Ana primary, Rui secondary, Mei override, actor shown |
| Active page targeting | Resolve shift and override when each step fires |
| Fired step | Immutable recipient snapshot |
| Escalation timer | Persisted `next_escalation_at` + delayed `oncall.escalation` outbox row (`delaySeconds: 300`, `deadlineSeconds: 120`) drained by workflows `oncall` lane (`pollMs: 1000`), minute safety sweep; no Cloud Tasks/cron paging |
| Shift or override transition | No automatic page transfer or repage |
| No active coverage at step | Record uncovered, page nobody, keep page open |
| Acknowledgement versus resolve | Both facts persist; resolve never reopens; late ack is no-op |
| Severity update on active page | Record only; no reroute during MVP |
| Ack update recipients | Successfully paged responders except actor |
| Ack update priority | Normal; no DND bypass |
| Ack update content | Actor, page title, time, link; no payload |
| Acknowledgement push to unpaged members | Not in MVP |
| Page visibility | All workspace members see actor, time, and delivery summary |
| MVP access | Workspace membership only; no on-call role matrix |
| On-call API scopes | Deferred to future scope |
| Source secret visibility | Shown once at creation or rotation; never returned after; previous accepted 24 h during rotation grace |
| Source identity | Event identity and alert identity are required payload JSON-path mappings, not headers |
| Source payload limits | Request body 1 MiB; mapped title 512 chars; summary 2 KiB |
| Dead letters | 90 days (engine constant), documented exception; mirror settled rows 30 days |
| Raw payload | Never stored and not displayed in MVP |
| Page timeline naming | `on_call_page_event` append-only timeline; inbound normalized events `on_call_source_event`; source config `on_call_event_source`; invalid payloads `on_call_parse_failure` |
| Page timeline audit | Every append goes through `appendOnCallPageEvent` and emits `on_call_page_event.create` on the same transaction (mirrors `incident_event`); page transition emits `on_call_page.update`; create-only event action; audit 180 days vs timeline 90 days |
| Inbound provider event audit | No per-row audit for deliveries, duplicates, parse/auth/replay failures or delivery attempts; only source config mutations audited (secrets redacted); event data retained 90 days, parse failures 30 days, dedupe 30 days |
| Audit log retention | 180 days |
| Delivery diagnostics | Summary in MVP; provider-level detail deferred |
| Readiness | Computed live; never stored as a flag |
| Unready responder | Warn and require confirmation; never block shift save |
| Stale device | Unknown after 30 days without state |
| Push retry | Three attempts within 30 seconds, then terminal |
| Terminal device failure | Escalate immediately without waiting the delay |
| Source activation gate | Blocked with zero Ready devices in workspace |
| iOS readiness ceiling | Time Sensitive only counts as Limited |
| Retention posture | B — Balanced; raw payload never stored; dead-letter 90-day exception |
| Identity source | Auth.js v5 (`next-auth` 5 beta) in `apps/dashboard` is the only workspace-member identity source; `apps/status-page` viewer auth is separate |
| Dashboard access | tRPC `protectedProcedure` resolves session + `workspace-slug` cookie via `resolveActiveWorkspace`; browser holds no on-call token; no HMAC |
| Mobile app | In MVP; platform/third-party dependencies handled while building the app |
| Mobile sign-in | Dashboard browser handoff with one-time code |
| Device token | Opaque, hashed, 90 days sliding, one user and workspace and device |
| Device token rotation | Refresh invalidates the previous token |
| Device token revocation | Immediate on device revoke, sign-out, or member removal |

### 15.2 Open decisions

| Decision | Needed before | Recommendation |
| --- | --- | --- |
| Raw payload display | Post-MVP | Add with permissions and redaction |
| Auto-resolve timeout | Beta | No automatic resolve in MVP |
| Escalation delay configurability | Beta | Five-minute default; configurable later |
| First named provider runtime adapter | Post-MVP | Choose from partner demand; templates/auth modes already cover senders |
| Billing gate | Public launch | Not enforced during beta |
| Beta support owner | Before beta | Named person with escalation path |
| Slack levels 2 and 3 | Partner demand | Build on the [§2.7](#27-slack-audit-mirror) seams; no channel lifecycle before asked for |
| Voice provider | Voice beta build | Twilio Programmable Voice; no recording |
| DTMF acknowledgement | Post-beta | Not in beta; voice is delivery only |
| Mobile app decisions | Mobile build | In MVP; open build questions in [§16.3](#163-mobile-app-tbd-questions): multiple devices, capability set, resolve, roster placement, test page targeting, self-removal reason, offline ack queue, Android full-screen intent, permanent iOS ceiling, mobile app location, Expo push client, handoff/deep links, external dependencies |

### 15.3 Risks

| Risk | Trigger | Response |
| --- | --- | --- |
| Push-only misses page | Partner reports late or missing page | Escalation continues; publish limitation; consider SMS earlier |
| Critical Alerts denied | Apple rejection | Ship Time Sensitive; reapply with evidence |
| Android DND denied | User does not grant access | Show Limited readiness and a warning on shift save |
| Calendar setup too heavy | Partners create shifts manually each week | Add repeating rotation blocks |
| Recurrence edits confusing | Partner changes wrong scope | Require explicit edit scope and preview |
| Provider webhook mapping fails | Real payload has unstable identity | Provider mapping templates; improve preview; add runtime adapter post-MVP |
| Provider auth mismatch | Sentry signature or Datadog/New Relic header token misconfigured | Setup template instructions, test notification, 401 auth-failure counter visible |
| Duplicate pages across sources | Two monitoring tools report same incident | Accept in MVP; document; defer correlation |
| Page storm | Many events at once | Rate limit and coalescing before beta |
| Missed page erodes trust | Any product-caused miss | Treat as incident; pause beta if repeated |
| Responsibility unclear | No support owner during beta | Assign before onboarding |
| Docs drift | Plan and specs disagree | History files frozen; current plan in this doc + INDEX + EVENT_SOURCES |
| Provider auth replay | Replayed signed/header request | Sentry timestamp ±300 s + dedupe; Datadog/New Relic dedupe + header-token secrecy |
| Membership-only access | Any member can rotate a source secret | Show secrets once, never return them, audit rotation, 24 h grace |
| Slack failure mistaken for page failure | Partner reads a missing Slack message as a missed page | Mirror failures are warnings; Slack is never the paging channel |
| Slack firehose unreadable | Many concurrent pages in one channel | Trigger for level 3 per-page channels |
| Channel renamed or bot removed | Mirror sends fail | Send by channel ID; terminal error marks mirror `needs_reconnect` and warns |
| Voice call cannot bypass DND | User has not added the number to Favorites | Onboarding step plus readiness hint; never treated as a paging guarantee |
| Cron delays paging | Escalation timer placed in a workflows cron | Persisted due time + delayed `oncall.escalation` outbox row on the workflows `oncall` lane (`pollMs: 1000`) + minute safety sweep; never a primary cron tick, no Cloud Tasks |
| Unready responder silently staffed | Shift saved with no reachable device | Warn, confirm, show badge, escalate on terminal failure |
| Retention decided ad hoc | Beta nears with no signed posture | Posture B locked; senior platform engineer + security sign-off before beta |
| No senior owner named | Retention sign-off drifts | Name senior platform engineer + security before beta |
| External approval delays | Apple/store review | Handle while building the mobile app (M4/M5); maintain Time Sensitive fallback |

### 15.4 Documentation reconciliation

History documents (`PRD.md`, `DESIGN.md`, `TECH.md`, `PLAN.md`, the numbered
`00`–`14` plans, and `plans/README.md`) are frozen and carry superseded /
consolidated banners. Do not edit their bodies or banners. Newly discovered
stale parts are recorded in this plan; documentation changes for planning live
only in `apps/on-call/docs/plans/`.

Current truth lives in this plan, `EVENT_SOURCES.md`, and `INDEX.md`:

- `INDEX.md` carries the current locked-decisions table, the pointer to mobile
  app TBD questions, the reading order, and the history policy.
- The five-feature scope, monitor launch gates, monitor-bound page model,
  200-monitor load test, multiple-schedule example, and the `apps/on-call`
  deployable are superseded by this plan's scope and the dashboard-only /
  workflows-async architecture.
- Event-source detail lives in `EVENT_SOURCES.md`; provider templates and auth
  modes are recorded there.

### 15.5 Decision process

Every open decision needs:

- Owner.
- Decision date.
- Consequence of delay.
- Product or engineering impact.
- Recorded choice in one source of truth.

### 15.6 Next planning session

Decisions baseline, retention posture, implementation architecture, Slack
mirror, provider webhook auth, and mobile deferral are recorded. Remaining:

1. Mobile app build questions in [§16.3](#163-mobile-app-tbd-questions) while
   building the app (in MVP).
2. Voice fallback design for the beta window: provider, OTP method, and
   answer-versus-acknowledge semantics.
3. Beta support owner named before beta.

No delivery owners and no capacity are assigned. Work is ordered by dependency
and evidence. No dates until ownership exists.

Finish with delivery milestones that have named owners and capacity.

---

## 16. Appendix

### 16.1 Acceptance-scenario index

| Part | Scenarios |
| --- | --- |
| [2.7](#27-slack-audit-mirror) | Slack audit mirror (7) |
| [3.11](#311-acceptance-scenarios) | Schedule calendar (14) |
| [4.12](#412-acceptance-scenarios) | Event sources (15) |
| [5.10](#510-acceptance-scenarios) | Escalation and pages (17) |
| [6.7](#67-audit-visibility) | Audit visibility and page timeline audit (6) |
| [6.10](#610-product-acceptance-scenarios) | Acknowledgement awareness (10) |
| [7.10](#710-acceptance-scenarios) | Mobile and push (12) |
| [8.9](#89-acceptance-scenarios) | Device readiness (16) |
| [9.10](#910-acceptance-scenarios) | Identity and access (13) |
| [10.5](#105-acceptance-scenarios) | Dashboard (15) |
| [12.10](#1210-acceptance-scenarios) | Retention and failures (16) |

### 16.2 MVP success checklist

From [§2.5](#25-mvp-success-conditions), restated as the gate for beta entry:

- [ ] A design partner configured a real external webhook without engineering help.
- [ ] A real critical event reached a phone with Do Not Disturb enabled.
- [ ] Primary did not acknowledge; secondary was paged.
- [ ] A responder acknowledged from the notification.
- [ ] Dashboard showed actor and acknowledgement time.
- [ ] A role override routed pages correctly for its window.
- [ ] Expired override restored the original shift assignment.
- [ ] A coverage gap was visible before it caused a missed page.
- [ ] No duplicate page was created by repeated source delivery.
- [ ] A service restart did not lose a persisted event or escalation.
- [ ] A terminal delivery failure escalated without waiting the full delay.
- [ ] Source activation was blocked while the workspace had no Ready device.
- [ ] A page appeared in the configured Slack channel with one message per
      lifecycle event and no page delay caused by a Slack failure.

### 16.3 Mobile app TBD questions

The mobile app is in MVP. These are the open build questions to close while
building it; the platform/third-party setup checklist also closes alongside the
build. Nothing here blocks the dashboard/services/workflows base.

- Mobile capability set — A (page list/detail, acknowledge, resolve, device
  registration, test page, read-only roster), B (A + self-removal with cover
  check and override request for self), or C (B + shift/source configuration);
  recommendation A+. Sub-questions: is manual resolve a mobile action or
  dashboard-only; roster on home screen or tab; can a device token request a
  test page for another responder; should self-removal be in the MVP.
- Multiple devices per user (recommendation: allow and page all active devices).
- Mobile resolve action; roster placement; test page targeting; self-removal
  reason field.
- Offline acknowledgement queue behaviour (plan says no optimistic success/no
  offline queue in MVP; confirm).
- Android full-screen intent requirement.
- Permanent iOS ceiling if Critical Alerts is refused (accept Time Sensitive as
  permanent ceiling with Limited readiness, state clearly).
- Mobile backend location: device-token routes and browser-handoff one-time-code
  exchange live as dashboard API route handlers over `packages/services`; push
  delivery, receipt polling, and token expiry live in `apps/workflows`.
- Mobile app location in the repo (e.g. `apps/on-call-mobile` or another name).
- Expo push client + receipt loop in `apps/workflows` (or a small shared package)
  and `EXPO_ACCESS_TOKEN` env.
- Device-token API auth: hashed token + Bearer + existence-only
  `isWorkspaceMember` check for removed members.
- Mobile sign-in handoff: one-time code minted by a dashboard API route; exact
  deep-link scheme and bundle IDs.
- Platform/third-party setup handled while building the mobile app: Apple
  Developer team, Critical Alerts entitlement application, APNs key, Firebase/FCM
  project, Expo/EAS project + access token, TestFlight and Play internal testing
  accounts, at least one physical Android and one iPhone, partner
  recruitment/sample payloads. These gate M4/M5 and beta evidence, not the base
  milestones.
