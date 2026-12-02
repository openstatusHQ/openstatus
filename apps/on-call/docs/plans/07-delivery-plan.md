> Consolidated into [ON-CALL-MVP-PLAN.md](./ON-CALL-MVP-PLAN.md). This file is kept for history.

# 07 — Delivery plan

**Status:** Draft
**Depends on:** [`01-mvp-scope.md`](./01-mvp-scope.md), [`02-schedule-calendar.md`](./02-schedule-calendar.md), [`03-event-sources.md`](./03-event-sources.md), [`04-escalation-pages.md`](./04-escalation-pages.md), [`05-mobile-and-push.md`](./05-mobile-and-push.md), [`06-dashboard.md`](./06-dashboard.md), [`13-identity-and-access.md`](./13-identity-and-access.md), [`14-retention-and-failures.md`](./14-retention-and-failures.md)
**Next:** [`08-design-partner-beta.md`](./08-design-partner-beta.md)

## 1. Sequencing principle

Build one end-to-end path early. Expand after a real phone receives and
acknowledges a real event.

Do not wait for every screen, hardening task, or optional integration.

## 2. First vertical slice

```text
Member creates source -> sends sample -> event creates page ->
primary receives push -> primary acknowledges -> dashboard shows actor
```

This slice can use a temporary setup surface. It still needs real push to a real
phone.

## 3. Milestones

### M0 — Decisions and external starts

- Confirm acknowledgement notification and audit visibility rules.
- Record MVP access rule: workspace membership only. Permissions deferred.
- Close mobile capability set.
- Senior review of retention and failure handling.
- Hosting target deferred. Decide when a deploy is required.
- Start Critical Alerts entitlement application.
- Create Expo and Apple/Firebase projects.
- Recruit first three design partners.
- Collect real sample webhook payloads.

**Evidence:** named decisions, external applications submitted, sample payloads
in hand.

### M1 — Schedule calendar

- One-time shifts.
- Recurring shift series.
- Exceptions and edit scopes.
- Overlap and gap validation.
- Four-week preview.
- Overrides and self-removal cover check.

**Evidence:** a user defines four weeks of coverage and repeats it. Three-person
rotation is created through three explicit series.

### M2 — Generic webhook ingestion

- Source instance and secret.
- Signed request validation.
- Sample preview.
- Field and severity mapping.
- Event persistence.
- Deduplication.
- Open, update, resolve.
- Severity routes.

**Evidence:** two different senders deliver real-shaped events. Duplicate and
resolve behave correctly.

### M3 — Escalation and acknowledgement

- Create page from event.
- Page primary.
- Delay.
- Page secondary.
- Acknowledge from dashboard.
- Notify paged responders of acknowledgement using normal priority.
- Resolve from source or manually.
- Delivery, acknowledgement, and escalation history.
- Immutable step snapshots across shift and override boundaries.
- Restart safety.

**Evidence:** primary does not answer; secondary is paged; acknowledgement stops
escalation; paged responders see who acknowledged; page history distinguishes
paged roster from current roster.

### M4 — Mobile push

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

### M5 — Do Not Disturb proof

- iOS Time Sensitive until Critical Alerts approved.
- Android high-importance channel and DND access.
- Permission troubleshooting.
- Device readiness shown in dashboard.
- Device state report and stale detection.

**Evidence:** iPhone and Android both alert with DND enabled to the approved
platform level. A stale or revoked device shows Unknown or Unreachable.

### M6 — Self-service dashboard

- Overview.
- Shift calendar.
- Source setup and log.
- Page list and detail.
- Self-removal.
- Readiness badges and unready save confirmation.
- Source activation gate on Ready devices.
- Direct signed server-to-server call to on-call.
- Warning states.

**Evidence:** a design partner configures a shift and source without support. An
unready responder produces a warning and a recorded confirmation. Activation is
blocked with zero Ready devices.

### M7 — Internal dogfood

- Run team schedule on the product.
- Weekly artificial page.
- One escalation drill.
- One DND drill per platform.
- One invalid payload drill.
- One delivery-failure drill.
- Fix setup friction before partners.

**Evidence:** two consecutive weeks without a missed internal test.

### M8 — Design-partner beta

- Five partners onboarded.
- Real event sources configured.
- Weekly check-ins.
- Metrics instrumented.
- Support owner active.

**Evidence:** beta exit gates in [`08-design-partner-beta.md`](./08-design-partner-beta.md).

## 4. Dependency order

```text
M0 -> M1 -> M2 -> M3 -> M4 -> M5 -> M6 -> M7 -> M8
```

Parallel work:

- Mobile project and entitlement from M0.
- Dashboard shell from M1.
- Partner recruitment from M0.
- Security and retention review before M7.

M5 can run alongside M3 and M4, but release waits for DND evidence.

## 5. Critical path

1. Schedule calendar.
2. Generic webhook ingestion.
3. Escalation engine.
4. Push delivery.
5. DND proof.
6. Self-service setup.

External approval and physical devices are on the same path. Do not treat them
as end-stage polish.

## 6. Quality gates per milestone

A milestone is complete only when:

- Demo evidence exists.
- Failure path is visible in product.
- Relevant acceptance scenarios pass.
- Audit history is correct.
- Docs match what was built.
- No launch-critical decision remains hidden.

## 7. Staffing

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
