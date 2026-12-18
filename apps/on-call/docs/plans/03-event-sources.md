> Consolidated into [ON-CALL-MVP-PLAN.md](./ON-CALL-MVP-PLAN.md). This file is kept for history.

# 03 — Event sources

**Status:** Draft
**Depends on:** [`01-mvp-scope.md`](./01-mvp-scope.md)
**Next:** [`04-escalation-pages.md`](./04-escalation-pages.md)

## 1. Decision

Generic signed webhook is the only MVP event source.

OpenStatus monitors are excluded. Named provider adapters come after MVP.

Multiple source instances are allowed per workspace.

## 2. Source model

Separate:

- **Source type:** adapter definition. Only generic webhook exists.
- **Source instance:** workspace-owned connection with its own secret and mapping.
- **Event:** one received delivery.
- **Alert:** stable condition shared by open, update, and resolve events.

Every event belongs to one source instance. Every page belongs to one source
instance and one alert.

Events from different sources are not correlated in the MVP.

## 3. Source setup journey

1. A member selects Generic Webhook.
2. A member names source.
3. System shows endpoint and signing secret.
4. A member sends sample payload.
5. System shows parsed event: action, alert identity, event identity, severity,
   title, summary, and time.
6. A member maps provider severity values.
7. A member selects escalation policy for each severity and a required default.
8. A member sends test page.
9. Responder acknowledges test page.
10. A member activates source.

Source remains inactive until a valid sample and test page complete.

## 4. Field mapping

Required mapping:

- Event identity.
- Alert identity.
- Action: open, update, resolve.
- Severity.
- Title.

Optional mapping:

- Summary.
- Occurred time.

Provider severity maps to critical, major, or minor. Unknown severity uses the
source fallback and records a warning.

No user-written code, scripts, or arbitrary transforms.

## 5. Alert identity and deduplication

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

## 6. Lifecycle

### Open

Creates alert and page through severity route.

### Update

Updates page metadata. Provisional behaviour: record severity change but do not
reroute or restart escalation on an active page.

### Resolve

Resolves the matching page and stops escalation. No matching alert is recorded as
unmatched and pages nobody.

A source without resolve events produces pages that resolve manually.

## 7. Severity routing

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

## 8. Authentication and safety

- Per-source shared secret.
- Signed requests with timestamp.
- Replay rejection.
- Maximum payload size.
- Per-source request rate limit.
- Credential rotation and revocation.
- Source disable without deleting history.
- Secret shown only at creation or rotation.

## 9. Failure handling

- Invalid credential: reject and page nobody.
- Invalid payload: record failure and page nobody.
- Unknown severity: use fallback, record warning.
- No route: use default route.
- Duplicate event: success without effect.
- Disabled source: never page.
- Persistence failure: return failure so sender retries.
- Paging failure after persistence: retry from stored event.

## 10. Operator visibility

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
in the MVP. Readiness is defined in
[`12-device-readiness.md`](./12-device-readiness.md).

## 11. Open items

- Retention, invalid-event handling, and degraded-source rules. See
  [`14-retention-and-failures.md`](./14-retention-and-failures.md), open for
  senior review.
- Raw payload display. Deferred with permissions.
- Active-page severity update behaviour.
- First named provider adapter after MVP.
- Mapping version behaviour when configuration changes.

## 12. Acceptance scenarios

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
