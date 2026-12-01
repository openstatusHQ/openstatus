# EVENT SOURCES — On-call

**Status:** Draft — detail for `plans/03-event-sources.md`
**Date:** 2026-12-01
**Scope:** MVP event ingestion
**Companions:** `plans/03-event-sources.md`

---

## 1. Purpose

This document defines how the MVP receives alerts from external systems and
turns them into pages.

The MVP supports **generic signed webhook** sources only. OpenStatus monitors are
not an on-call event source for the MVP. They can become one adapter later.

This document is authoritative for MVP event-source scope. Where `TECH.md`
assumes a monitor incident creates the page, this document narrows the MVP to
source-neutral ingestion.

## 2. Locked decisions

| Decision | Choice |
| --- | --- |
| MVP source type | Generic signed webhook |
| Source instances per workspace | Multiple |
| OpenStatus monitors as a source | Excluded from MVP |
| Named provider adapters | After MVP |
| Event lifecycle | Open, update, resolve |
| Ingestion response | Success only after the event is persisted |
| Alert deduplication | Required within one source instance |
| Cross-source correlation | Not in MVP |
| Team and service routing rules | Not in MVP |

## 3. Model

Four concepts must stay separate.

| Concept | Meaning |
| --- | --- |
| Source type | Adapter definition. Only generic webhook exists in the MVP |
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
- Ingestion credential.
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

The MVP uses one generic ingestion path. The source type selects the adapter;
do not create a separate URL scheme for every future provider.

The endpoint must:

1. Identify the source instance.
2. Verify the request credential.
3. Reject stale or replayed requests.
4. Enforce a maximum request size.
5. Parse the payload.
6. Persist the received event before returning success.
7. Return a stable result for duplicate deliveries.
8. Return failure when persistence fails, so the sender retries.

The source identifier does not authenticate the request. The credential does.

## 6. Credentials

Each source instance receives its own credential.

MVP requirements:

- Shared secret.
- Request signature.
- Request timestamp.
- Replay window.
- Secret rotation.
- Secret revocation.
- Rotation without recreating the source.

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

Mapping is configured per source instance. The MVP does not execute
user-supplied code or arbitrary transforms.

Event identity must identify one delivery. Alert identity must identify one
condition. Do not use a hash of the full payload as alert identity. Changeable
fields make the hash unstable.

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
2. Authenticate source instance.
3. Validate timestamp, replay, size, and content type.
4. Persist the raw event.
5. Normalize using the source mapping.
6. Validate event and alert identities.
7. Deduplicate by event identity.
8. Classify open, update, or resolve.
9. Apply the severity route.
10. Create, update, or resolve the page.
11. Record the result.
12. Return success or a retryable failure.

Ingestion and escalation are separate concerns. A stored event survives an
on-call service restart even if routing or paging has not completed.

## 13. Failure handling

| Failure | Behaviour |
| --- | --- |
| Missing or invalid credential | Reject. Record warning. Page nobody |
| Replayed request | Reject. Page nobody |
| Oversized payload | Reject with visible error |
| Unparseable payload | Record failure. Page nobody. Notify per open decision |
| Missing event identity | Reject. Source configuration is invalid |
| Missing alert identity | Reject. Source configuration is invalid |
| Unknown severity | Use configured fallback and record warning |
| No matching route | Use required default route |
| Database unavailable | Return failure so sender retries |
| Paging fails after persistence | Retry from stored event, not provider delivery |
| Duplicate delivery | Return success without side effects |
| Disabled source | Accept and record, or reject; never page |
| Resolve with no open alert | Record unmatched resolve. Page nobody |

Invalid payloads must never wake a responder. Failed ingestion must not
disappear without a visible record.

## 14. Limits and isolation

Apply limits per source instance and per workspace:

- Maximum request body size.
- Requests per minute.
- Events per hour.
- Bounded retry for normalisation and routing failures.
- Per-source failure isolation.

One misbehaving source must not block ingestion from another source.

A workspace-wide page storm guard is required before design-partner beta. It is
not part of the first ingestion slice.

## 15. Open decisions

These decisions remain open. No implementation should treat a provisional
behaviour as permanent.

1. Which named provider adapter follows the generic webhook.
2. Whether an update event may change severity and escalation for an active
   page.
3. Raw payload retention period. See
   [`plans/14-retention-and-failures.md`](./plans/14-retention-and-failures.md),
   open for senior review.
4. Whether an unparseable event notifies the source owner in-product or only
   appears in the event log. See
   [`plans/14-retention-and-failures.md`](./plans/14-retention-and-failures.md).

Provisional until decision 2 closes: record update events and metadata changes,
but do not re-route an active page.

## 16. Operator flow

1. Create a generic webhook source.
2. Name it and receive endpoint and credential.
3. Send a sample event.
4. Preview the parsed action, alert identity, severity, and title.
5. Configure provider severity mapping.
6. Configure severity routes and the default route.
7. Send a test page.
8. Acknowledge the test page from the mobile app.
9. Activate the source.

The source detail screen shows:

- Enabled state.
- Endpoint.
- Credential rotation.
- Last event time.
- Last successful page time.
- Last validation error.
- Last authentication error.
- Duplicate event count.
- Route miss count.

## 17. MVP exclusions

- OpenStatus monitors as an on-call source.
- Named provider adapters.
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
- Confirm credential and replay rules.
- Define event and payload retention needs.

**Exit:** two sample senders can be described using one normalized event model.

### E1 — Ingestion core

- Generic source instance.
- Signed ingestion endpoint.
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
10. Credential rotation does not recreate or break the source.
11. A restart during ingestion does not lose a persisted event.
12. Events from two source instances remain separate.
