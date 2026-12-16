# EVENT SOURCES — On-call

**Status:** Draft — detail for `plans/ON-CALL-MVP-PLAN.md` §4
**Date:** 2026-12-01
**Scope:** MVP event ingestion
**Companions:** `plans/ON-CALL-MVP-PLAN.md`

---

## 1. Purpose

This document defines how the MVP receives alerts from external systems and
turns them into pages.

The MVP supports **generic webhook** event sources with provider-compatible
auth modes. Datadog, Sentry and New Relic templates are UI presets (auth
instructions, suggested field mapping, sample payload), not runtime adapters.
Named provider OAuth/SDK adapters come after MVP. OpenStatus monitors are not an
on-call event source for the MVP.

This document is authoritative for MVP event-source detail. Where `TECH.md`
assumes a monitor incident creates the page, this document narrows the MVP to
source-neutral ingestion.

## 2. Locked decisions

| Decision | Choice |
| --- | --- |
| MVP source type | Generic webhook with provider-compatible auth modes |
| Provider setup templates | Datadog, Sentry, New Relic, Custom (UI presets, not runtime adapters) |
| Auth modes | Sentry hex HMAC of raw body (`Sentry-Hook-Signature`); static bearer header token for Datadog/New Relic; optional Standard Webhooks for scripted senders |
| Source instances per workspace | Multiple |
| OpenStatus monitors as a source | Excluded from MVP |
| Named provider runtime adapters | After MVP |
| Event lifecycle | Open, update, resolve |
| Ingestion response | Success only after the event is persisted |
| Request body / field limits | 1 MiB body; title 512 chars; summary 2 KiB |
| Identity mapping | Event identity and alert identity are required payload JSON-path mappings, not headers |
| Credential rotation | Previous secret accepted for 24 h grace, then cleared |
| Alert deduplication | Required within one source instance |
| Cross-source correlation | Not in MVP |
| Team and service routing rules | Not in MVP |
| Disabled source response | 410 Gone |

## 3. Model

Four concepts must stay separate.

| Concept | Meaning |
| --- | --- |
| Source type | Adapter definition. Only generic webhook exists in the MVP; provider templates are presets |
| Source instance | A workspace-owned configured connection |
| Event | One received delivery with a provider event identity |
| Alert | A stable condition identified across open, update, and resolve events |

One workspace can create many source instances. Every event belongs to one
source instance. Every page belongs to one source instance and one alert.

Events from different source instances are not correlated in the MVP. Two
sources reporting the same outage create two pages.

## 4. Source instances

A generic webhook source instance contains:

- Workspace.
- Operator-facing name.
- Enabled state.
- Provider template / auth mode.
- Credential fields (`secret`, `previous_secret`,
  `previous_secret_expires_at`).
- Field mapping.
- Provider severity mapping.
- Default internal severity.
- Severity routes.
- Required default route.
- Test state.
- Last event and last successful page times.

A source instance is inactive until its operator completes a valid sample event
and a test page.

## 5. Ingestion endpoint

The MVP uses one generic ingestion path, hosted as a dashboard API route and
executed through `packages/services`. The source instance selects its auth mode;
do not create a separate URL scheme for every future provider.

The endpoint must:

1. Identify the source instance.
2. Verify the request credential per the source auth mode on the **raw** body.
3. Reject stale or replayed requests.
4. Enforce the 1 MiB request size cap before parsing (413 on `Content-Length`
   and bounded read).
5. Parse the payload.
6. Persist the event before returning success (normalized fields; raw payload is
   never stored).
7. Normalize/map using the source mapping and validate event/alert identities.
8. Deduplicate by event identity.
9. Create/update/resolve the page in the request transaction and enqueue push /
   escalation outbox rows for `apps/workflows`.
10. Return a stable result for duplicate deliveries.
11. Return failure when persistence fails, so the sender retries.

The source identifier in the URL does not authenticate the request. The
credential does.

## 6. Credentials

Each source instance receives its own credential. The credential is shown only
in the creation or rotation response and never returned again.

Auth modes:

| Auth mode | Used by | Verification |
| --- | --- | --- |
| `hmac-sha256-body-hex` | Sentry internal-integration webhooks | `Sentry-Hook-Signature` = lowercase hex HMAC-SHA256 of raw request body with the integration Client Secret; constant-time compare. `Sentry-Hook-Timestamp` is optional best-effort freshness (±300 s), not part of signed content. |
| `header-token` | Datadog webhooks, New Relic webhook destinations | `Authorization: Bearer <secret>` header; constant-time compare against current, then previous during grace. No body signature; HTTPS-only. |
| `standard-webhooks` (optional) | Scripted/internal senders | Reuse `@openstatus/webhook` `verify` (`webhook-id`, `webhook-timestamp`, `webhook-signature`). Not used by the three provider templates. |

MVP requirements:

- Per-source secret with `secret`, `previous_secret`,
  `previous_secret_expires_at` columns.
- Raw body verified before JSON parsing.
- Request timestamp check where supported (Sentry ±300 s best effort); dedupe on
  mapped event identity otherwise.
- Replay rejection per above; duplicate delivery returns 200 with no new effect.
- Secret rotation keeps the previous secret accepted for 24 h, then clears it;
  rotation does not break the configured source.
- Secret revocation; source disable without deleting history.

A credential change must not alter existing alerts, pages, or history.

## 7. Field mapping

A generic webhook has no fixed vendor schema. The operator maps fields for:

| Field | Required | Purpose |
| --- | --- | --- |
| Event identity | Yes | Prevent duplicate delivery effects |
| Alert identity | Yes | Connect open, update, and resolve events |
| Action | Yes | Open, update, or resolve |
| Severity | Yes | Route to the correct escalation policy |
| Title | Yes | Page and notification title |
| Summary | No | Extra context on the page |
| Occurred time | No | Time reported by the sender |

Mapping is a JSON-path lookup configured per source instance. Provider templates
suggest paths; the operator can edit them. The MVP does not execute
user-supplied code or arbitrary transforms. Mapped title is capped at 512
characters and summary at 2 KiB.

Event identity must identify one delivery (a payload field, not a header).
Alert identity must identify one condition. Do not use a hash of the full
payload as alert identity; changeable fields make the hash unstable.

## 8. Normalized event

Every event is stored in source-neutral form before routing:

- Source instance.
- Provider event identity.
- Provider alert identity.
- Lifecycle action.
- Internal severity.
- Title.
- Optional summary.
- Occurred time.
- Received time.
- Processing state.
- Failure reason, when processing fails.
- Redacted provider metadata.

Internal severity uses the existing vocabulary: **critical**, **major**,
**minor**.

Provider severity names are mapped during normalization. They must not reach
escalation logic.

An unknown provider severity uses the source's configured fallback severity. It
also records a visible warning. The event is not silently discarded.

## 9. Lifecycle

### Open

Creates an alert and a page according to its severity route.

A repeated open for an already-open alert is a duplicate. It updates the
existing alert at most; it never creates a second page.

### Update

Updates metadata on an existing alert. It does not create a second page.

Provisional MVP behaviour: record the update and any severity change, but do not
re-route or restart escalation on an active page. This is temporary until the
open decision in section 15 closes.

### Resolve

Resolves the matching page and stops escalation.

A resolve with no matching open alert is recorded as unmatched. It pages nobody.

A new open after a resolve is a new occurrence of the same alert and creates a
new page.

Sources without recovery events produce pages that resolve manually. The
product must not claim automatic recovery when the source cannot send one.

## 10. Deduplication

Two identities are required:

| Identity | Deduplication scope |
| --- | --- |
| Event identity | Source instance plus provider event identity |
| Alert identity | Source instance plus provider alert identity |

Rules:

- Same event identity: accept idempotently and produce no second effect.
- Same alert identity while open: update or ignore, never page twice.
- Same alert identity after resolve: start a new occurrence and a new page.
- Different source instances: always separate alerts in the MVP.

The alert identity must remain stable across open, update, and resolve events.
If the provider changes the identity between those events, recovery cannot find
the original page and the operator must see that failure.

## 11. Severity routing

Routing is source-scoped and single-team.

For each source instance:

1. Map provider severity to critical, major, or minor.
2. Map each internal severity to an escalation policy or to “do not page.”
3. Require one default route.
4. Record which route handled the event.
5. Never page through an implicit fallback.

Example:

| Internal severity | Action |
| --- | --- |
| Critical | Critical escalation policy |
| Major | Standard escalation policy |
| Minor | Record event, do not page |

A route with action “do not page” still records the event. A missing route is a
configuration error, not a decision to ignore an event.

The MVP does not support service-name conditions, team rules, expression
languages, or cross-team handoff.

## 12. Ingestion flow

1. Receive request.
2. Read raw body with a 1 MiB bounded read and authenticate the source instance
   per its auth mode (Sentry hex HMAC, header token, or Standard Webhooks).
3. Validate timestamp/replay, size, and content type.
4. Parse JSON and persist the event (normalized fields only; raw payload is never
   stored).
5. Normalize using the source mapping.
6. Validate event and alert identities.
7. Deduplicate by event identity.
8. Classify open, update, or resolve.
9. Apply the severity route.
10. Create, update, or resolve the page.
11. Record the result.
12. Return success or a retryable failure.

Ingestion and escalation are separate concerns. A stored event survives a
dashboard or workflows restart even if routing or paging has not completed.

## 13. Failure handling

| Failure | Behaviour |
| --- | --- |
| Missing or invalid credential (signature or header token) | 401. Record auth failure count. Page nobody |
| Stale Sentry timestamp outside ±300 s | 401. Record replay count. Page nobody |
| Replayed request (duplicate event identity) | 200. No new effect. Page nobody |
| Oversized payload (>1 MiB) | 413 before parse. Metadata only. Page nobody |
| Unparseable payload | Record failure. Page nobody. Notify per open decision |
| Missing event identity | Reject. Source configuration is invalid |
| Missing alert identity | Reject. Source configuration is invalid |
| Unknown severity | Use configured fallback and record warning |
| No matching route | Use required default route |
| Database unavailable | Return failure so sender retries |
| Paging fails after persistence | Retry from stored event, not provider delivery |
| Duplicate delivery | Return success without side effects |
| Disabled source | 410 Gone. Rejected count. Never page; not an auth failure |
| Resolve with no open alert | Record unmatched resolve. Page nobody |

Invalid payloads must never wake a responder. Failed ingestion must not
disappear without a visible record.

## 14. Limits and isolation

Apply limits per source instance and per workspace:

- Maximum request body size: 1 MiB.
- Requests per minute.
- Events per hour.
- Bounded retry for normalisation and routing failures.
- Per-source failure isolation.

One misbehaving source must not block ingestion from another source.

A workspace-wide page storm guard is required before design-partner beta. It is
not part of the first ingestion slice.

## 15. Open decisions

1. Which named provider runtime adapter follows the generic webhook and templates.
2. Whether an update event may change severity and escalation for an active page.
3. Mapping version behaviour when configuration changes.
4. Whether an unparseable event notifies the source owner beyond the event log.

Retention and failure-handling choices are locked in
`plans/ON-CALL-MVP-PLAN.md` §12 (raw payload never stored, posture B, disabled
source 410, degraded source 5 failures/10 min auto-clear).

Provisional until decision 2 closes: record update events and metadata changes,
but do not re-route an active page.

## 16. Operator flow

1. Create a generic webhook source and choose a provider template (Datadog,
   Sentry, New Relic, Custom) or Custom.
2. Name it and receive endpoint + auth setup: provider Client Secret
   instructions for Sentry, generated bearer token for Datadog/New Relic, or
   optional Standard Webhooks secret for custom senders.
3. Trigger a test notification from the provider or send a signed sample.
4. Preview the parsed action, alert identity, event identity, severity, and
   title.
5. Configure field mapping, provider severity mapping, routes, and the default
   route.
6. Send a test page.
7. Acknowledge the test page (dashboard or mobile app).
8. Activate the source.

The source detail screen shows:

- Enabled state.
- Endpoint.
- Auth mode / provider template.
- Credential rotation (24 h grace) and revocation.
- Last event time.
- Last successful page time.
- Last validation error.
- Last authentication error.
- Duplicate event count.
- Route miss count.

## 17. MVP exclusions

- OpenStatus monitors as an on-call source.
- Named provider runtime adapters (templates and auth modes are in MVP).
- OAuth connections.
- Cross-source alert correlation.
- Team or service routing rules.
- User-written transforms or scripts.
- Source acknowledgement synchronisation.
- Bi-directional provider sync.
- Automatic incident creation.

## 18. Delivery phases

### E0 — Contract

- Confirm event, alert, and lifecycle identities.
- Collect two unrelated sample payloads.
- Confirm provider auth modes and replay rules.
- Confirm 1 MiB body and field caps; retention locked in plan §12.

**Exit:** two sample senders can be described using one normalized event model.

### E1 — Ingestion core

- Generic source instance with provider auth modes (Sentry hex HMAC, header token, optional Standard Webhooks).
- Raw-body verification before parse; 1 MiB cap; ingestion endpoint.
- Event persistence.
- Field mapping.
- Normalization.
- Deduplication.
- Severity routing into existing escalation.
- Open, update, and resolve handling.

**Exit:** duplicate delivery produces one effect. Duplicate open produces one
page. Resolve closes the original page.

### E2 — Operator surfaces

- Source creation and detail.
- Sample event preview.
- Severity mapping.
- Route configuration.
- Credential rotation and revocation.
- Event and error log.
- Enable and disable.

**Exit:** an operator connects a source, previews an event, routes it, and
diagnoses a rejected payload without support.

### E3 — Hardening

- Rate limits.
- Replay protection verification.
- Event retention.
- Source health warnings.
- Ingestion metrics and alerts.
- Workspace page storm guard.
- Mapping version handling.

**Exit:** a misbehaving source cannot block another source or produce unbounded
pages.

## 19. MVP exit gates

1. Two webhook source instances receive events independently.
2. Same delivery twice produces one effect.
3. Same alert opened twice produces one active page.
4. Resolve closes only the matching alert.
5. Update events do not create a second page.
6. Unknown severity uses the configured fallback.
7. Invalid payload wakes nobody and appears in the source log.
8. A disabled source cannot page.
9. A responder acknowledges the resulting page from push.
10. Credential rotation does not recreate or break the source; previous secret works for 24 h then fails.
11. A restart during ingestion does not lose a persisted event.
12. Events from two source instances remain separate.
13. Sentry signature/timestamp checks and Datadog/New Relic header token checks behave per §6.
