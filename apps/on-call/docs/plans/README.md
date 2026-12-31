> Consolidated into [ON-CALL-MVP-PLAN.md](./ON-CALL-MVP-PLAN.md). This file is kept for history.

# On-call plan set

**Status:** Draft
**Date:** 2026-12-01
**Scope:** MVP to design-partner beta
**Team model:** One team, one schedule, primary and secondary responders

This folder holds the planning sequence for the OpenStatus on-call product. It
focuses on product decisions, user journeys, delivery order, and validation.
Detailed implementation specs remain in `apps/on-call/docs/`.

The plans in this folder supersede earlier ring-rotation assumptions and the
earlier five-feature MVP scope. OpenStatus monitors are not an on-call event
source in the MVP.

## Reading order

Read [`ON-CALL-MVP-PLAN.md`](./ON-CALL-MVP-PLAN.md) first. It is the
consolidated document; the numbered files below are kept for history. It also
carries decisions made after they were written: the read-only Slack audit
mirror, the beta voice fallback, the dashboard-first build order, schedule-owned
timezones only, and the `apps/on-call` / `apps/workflows` boundary.

| Order | File | Covers | Status |
| --- | --- | --- | --- |
| 1 | [`00-product-brief.md`](./00-product-brief.md) | Problem, user, golden path, principles | Draft |
| 2 | [`01-mvp-scope.md`](./01-mvp-scope.md) | What ships, what does not, success | Draft |
| 3 | [`02-schedule-calendar.md`](./02-schedule-calendar.md) | User-defined shifts, recurrence, exceptions, overrides | Draft |
| 4 | [`03-event-sources.md`](./03-event-sources.md) | Generic webhook, source setup, event lifecycle, deduplication | Draft |
| 5 | [`04-escalation-pages.md`](./04-escalation-pages.md) | Severity routing, policies, page lifecycle, acknowledgement | Draft |
| 6 | [`05-mobile-and-push.md`](./05-mobile-and-push.md) | Expo app, device registration, push, DND, acknowledgement | Draft |
| 7 | [`06-dashboard.md`](./06-dashboard.md) | Overview, calendar, source setup, page detail, self-removal | Draft |
| 8 | [`07-delivery-plan.md`](./07-delivery-plan.md) | Vertical slice, milestones, dependencies, order | Draft |
| 9 | [`08-design-partner-beta.md`](./08-design-partner-beta.md) | Recruitment, onboarding, metrics, support, exit gates | Draft |
| 10 | [`09-decisions-and-risks.md`](./09-decisions-and-risks.md) | Locked decisions, open decisions, risks | Draft |
| 11 | [`10-acknowledgement-awareness.md`](./10-acknowledgement-awareness.md) | Acknowledgement notifications and audit visibility | Draft |
| 12 | [`12-device-readiness.md`](./12-device-readiness.md) | Readiness levels, schedule warnings, unreachable escalation | Draft |
| 13 | [`13-identity-and-access.md`](./13-identity-and-access.md) | NextAuth reuse, dashboard calls, mobile handoff, device token | Draft |
| 14 | [`14-retention-and-failures.md`](./14-retention-and-failures.md) | Retention options, invalid events, degraded sources, purge | Open — senior sign-off |

## Future scopes

| File | Covers | Status |
| --- | --- | --- |
| [`11-permissions.md`](./11-permissions.md) | Roles, on-call API scopes, page and audit access | Deferred |

The MVP does not enforce owner, admin, or member roles inside on-call. Any
workspace member may configure and use it. Permissions return when a second team,
an external source owner, a public API, or an enterprise review requires them.

## Locked decisions

- One team and one schedule in the MVP.
- Primary and secondary responders per shift.
- User-defined shift dates and times. No hidden rotation order.
- Recurrence applies to one shift series at a time. Repeating rotation blocks
  are deferred.
- Primary receives a page first. Secondary receives it after the escalation
  delay.
- Critical severity uses the primary-then-secondary policy.
- Generic signed webhook is the only MVP event source.
- OpenStatus monitors are excluded from MVP on-call ingestion.
- Multiple webhook source instances per team are allowed.
- Push through the native Expo app is the only paging channel.
- Any workspace member may acknowledge. The page records who acknowledged.
- Overrides replace a role for a window without changing the shift.
- Self-removal requires full cover for the requested window.
- Fired steps keep an immutable recipient snapshot.
- Each escalation step resolves the active shift and override at its fire time.
- Shift handoff and override changes do not automatically transfer an active page.
- Acknowledgement stops escalation. Resolve never reopens; late acknowledgement is
  a no-op.
- Acknowledgement updates go only to successfully paged responders, excluding
  the actor.
- Acknowledgement updates use normal priority and never bypass DND.
- All workspace members see page acknowledgements and the page timeline.
- MVP access uses workspace membership only. No on-call role matrix and no
  on-call API scopes.
- Source secrets are shown only at creation or rotation. Stored secrets are never
  returned.
- Raw event payloads are not displayed in the MVP.
- Readiness is computed live, never stored.
- Unready responders warn but do not block a shift save.
- A terminal delivery failure for every device of a step escalates immediately.
- Source activation is blocked when the workspace has zero Ready devices.
- NextAuth in the dashboard is the only identity source.
- Dashboard calls on-call directly, server to server. The browser holds no
  on-call credential.
- Mobile signs in through a dashboard browser handoff and receives an opaque
  device token.
- Device tokens last 90 days, rotate on refresh, and are bound to one user, one
  workspace, and one device.
- Mobile capability set remains open. Configuration stays on the dashboard by
  default.

## Canonical story

Ana is primary this week. Rui is secondary. A critical event pages Ana. No
acknowledgement after five minutes pages Rui. Mei replaces Ana on Saturday from
14:00 to 18:00. Rui remains secondary. During that window, critical events page
Mei, then Rui. At 18:00, Ana returns. The page records who acknowledged and when.

## Next planning session

Senior review of retention and failure handling in
[`14-retention-and-failures.md`](./14-retention-and-failures.md). Close questions
1 to 11 and record one posture. Hosting and deployment stay deferred. Mobile
capability stays open until the mobile build.

No delivery owners and no capacity are assigned. The plan stays sequence-based,
with no dates.
