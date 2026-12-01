# PLAN — On-call

**Status:** Superseded
**Date:** 2026-11-28
**Scope:** v0 to design-partner beta
**Companions:** `PRD.md`, `DESIGN.md`, `TECH.md`

> **Superseded.** This document is history. Do not use it for new work.
> Current planning is [`plans/07-delivery-plan.md`](./plans/07-delivery-plan.md).
> Known stale parts: computed rotation phase, monitor attach phase, fixed
> nine-to-ten-week estimate, gate count, and admin-only launch gate.

---

## 1. What "done" means

v0 is done when a design partner's engineer, with the phone face down and Do Not
Disturb on, is woken by a page, acknowledges it from the lock screen, and the
rest of the team sees who has it.

Everything in this plan serves that one sentence.

## 2. Workstreams

Four tracks run in parallel. Only one is on the critical path at any time.

| Track | Owner | Scope |
| --- | --- | --- |
| **A — Server** | Backend | `apps/on-call`, schema, rotation, paging, sweeper, API |
| **B — Mobile** | Mobile | Expo app, device registration, push, permissions, ack |
| **C — Dashboard** | Frontend | Overview, schedule, page detail, self-removal, monitor attach |
| **D — Platform** | Infra / lead | Repo wiring, lint exemption, deploy, entitlement, design partners |

## 3. Phases

Each phase has an exit gate. A phase does not start until the previous gate
passes, except where the table says it runs in parallel.

### P0 — Foundations

**Duration:** 1 week
**Tracks:** A, D

- Create `apps/on-call` package, Hono app, health endpoint.
- Wire Effect runtime, layers, config schema.
- Add the schema tables to `packages/db`, generate the migration, apply it
  locally.
- Add the `db/` lint exemption and update the root `AGENTS.md` exception.
- Create `packages/on-call-shared` with credential, scope, and audit helpers.
- CI job: typecheck, unit tests, lint.

**Exit gate:** service boots, `/health` is green, migration applies to a fresh
database, `pnpm verify` passes.

### P1 — Rotation core

**Duration:** 1 week
**Tracks:** A

- Schedule and participant CRUD.
- Rotation resolver: position at an instant, override precedence, uncovered
  detection.
- DST-safe handoff using `@date-fns/tz`.
- Four-week preview from the same resolver.
- Self-removal cover check as a pure function over a window.

**Exit gate:** tests prove weekly rotation, override precedence, DST
correctness, and that a three-hour removal is blocked when cover ends after one
hour.

### P2 — Paging state machine

**Duration:** 1.5 weeks
**Tracks:** A

- Page creation with `dedup_key`.
- Step resolution, snapshot of the target user.
- Escalation sweep with claim and lease.
- Delivery sweep with claim and lease.
- Acknowledge as compare-and-set, resolve on recovery.
- Delivery registry with a recording provider standing in for push.
- Page events written for every transition.

**Exit gate:** with `TestClock`, a page escalates from primary to secondary,
acknowledgement stops escalation, a restart mid-escalation resumes from the
database, and two concurrent acks produce one winner.

### P3 — Push and the Expo app

**Duration:** 2 to 3 weeks
**Tracks:** A, B
**Starts:** after P2 exit gate

- Expo project, EAS build, development build for testers.
- Device registration, token refresh, revocation.
- Expo push provider with batching, retry, and receipt polling.
- Notification tap opens the page; acknowledge from the notification.
- Permission onboarding: notification permission, DND access on Android.
- Server and app agree on the payload contract.

**Exit gate:** a real device receives a page, acknowledges from the
notification, and the dashboard shows the ack within two seconds.

### P4 — Do Not Disturb bypass

**Duration:** 1 week of work, long external lead time
**Tracks:** B, D
**Starts:** day one, in parallel with P0

- Apply for the iOS Critical Alerts entitlement immediately. This is the
  longest lead item in the project.
- Ship `interruptionLevel: "timeSensitive"` while the application is pending.
- Android: notification channel with `bypassDnd`, full-screen intent, and a
  permission request flow.
- Detect the granted state on both platforms and report it to the server.
- Surface "DND access not granted" on the responder row.

**Exit gate:** with Do Not Disturb enabled on both an iPhone and an Android
device, a page produces a visible alert and a sound.

**Risk:** if the entitlement is refused, Time Sensitive remains the ceiling on
iOS. That is a product decision to accept, not a blocker to hide.

### P5 — Dashboard

**Duration:** 1.5 weeks
**Tracks:** C
**Starts:** after P2 exit gate

- Replace the `ComingSoon` page with the overview.
- Schedule detail with the four-week roster.
- Page detail with the delivery timeline and ack.
- Self-removal dialog with the cover check.
- Monitor detail aside: policy attachment and test page.
- Pages list.

**Exit gate:** every screen in `DESIGN.md` renders with real data, empty states,
and both themes.

### P6 — Hardening

**Duration:** 1 week
**Tracks:** A, C, D

- Page storm guard: per-workspace cap, coalescing.
- Unreachable responder state, driven by device and receipt data.
- Audit rows for every configuration change.
- Support runbook and delivery log view.
- Metrics and alerts from `TECH.md` §15.
- Graceful shutdown and lease release.
- Load test: 200 simultaneous pages.

**Exit gate:** a simulated 200-monitor outage produces a bounded number of
pages, no duplicate deliveries, and a readable incident view.

### P7 — Design partner beta

**Duration:** 2 weeks
**Tracks:** all

- 5 to 10 partners, chosen for small teams with real on-call pain.
- Onboarding call, app install, schedule setup, test page.
- Weekly check-in for two weeks.
- Instrumented: delivery rate, receipt failure rate, time to acknowledge,
  escalation rate.

**Exit gate:** at least five partners complete a week with a working schedule,
delivery success above 99 percent, and no missed page caused by the product.

## 4. Sequencing

```
P0 ──> P1 ──> P2 ──┬──> P3 ──> P4 ──> P6 ──> P7
                   └──> P5 ───────────┘

D: entitlement application starts in week 1, runs alongside everything
```

Critical path: P0, P1, P2, P3, P4. Dashboard and hardening have slack.

Rough total: 9 to 10 weeks of engineering, plus Apple's response time on the
entitlement.

## 5. Launch gates mapping

`PRD.md` §5 lists 17 gates. Ownership:

| Gate | Phase |
| --- | --- |
| 1, 2 — schedule created, primary and secondary visible | P1, P5 |
| 3 — page within one minute | P2, P3 |
| 4 — page reaches a DND phone | P4 |
| 5 — unanswered call escalates | P2 |
| 6, 7 — ack from dashboard and from push | P2, P3 |
| 8 — ack broadcast visible | P2, P5 |
| 9 — recovery resolves the page | P2 |
| 10 — override replaces the rotation | P1, P5 |
| 11, 12 — self-removal allowed and blocked | P1, P5 |
| 13 — empty schedule warns and escalates | P1, P2 |
| 14 — test page reaches a real phone | P3 |
| 15 — non-admin cannot change coverage | P0, P5 |
| 16 — audit rows | P0, P6 |
| 17 — storm is bounded | P6 |

## 6. Risk register

| Risk | Trigger | Response |
| --- | --- | --- |
| Critical Alerts entitlement refused | Apple rejection | Ship Time Sensitive, document the ceiling, reapply with usage evidence |
| Push-only loses a page | Partner reports a missed page | Escalation to next responder is already time-based; add SMS as an emergency channel earlier than planned |
| Effect v4 RC breaks | Dependency upgrade needed | Pin exactly, upgrade in one PR, never float the range |
| Decoupled service drifts from audit and scopes | A missing audit row | Shared library in P0, not later |
| Sweeper duplicates an escalation | Duplicate `page_step` | Claim and lease from P2, unique constraint on `(page_id, position)` |
| Design partners have no Android device | Beta skews to iOS | Recruit one Android partner explicitly |
| Scope creep into email, Slack, SMS | Feature requests during beta | Not in v0; keep the channel registry ready but empty |
| On-call engineer unreachable | No device, denied permission | Visible state before an incident, block adding a responder without a device |

## 7. Design partner plan

**Profile.** 5 to 10 teams, 3 to 15 engineers, already running monitors, no
dedicated SRE, currently using a channel alert or a spreadsheet.

**Commitment asked of them.** Install the app on every responder's phone,
grant notification and DND access, run a test page, and report any page that
arrives late or not at all.

**What we watch.**

- Delivery success rate and receipt failure rate.
- Time from trigger to first ack.
- Escalation rate. High means the primary is not reachable.
- Number of responders with no device or denied permission.
- Qualitative: did the page wake you, was the context enough, did the ack feel
  instant.

**Exit criteria.** Five partners complete a full week. Delivery above 99
percent. No missed page caused by the product. At least one real incident
handled end to end.

## 8. Definition of done, per phase

A phase is done when:

1. Code is merged and `pnpm verify` is green.
2. Tests cover the new behaviour, including the failure path.
3. The failure mode is visible in the product, not only in logs.
4. The relevant `PRD.md` launch gate passes.
5. The docs in `apps/on-call/docs/` match what was built.

## 9. Immediate next actions

1. Create the Expo project and the Apple developer team record.
2. Submit the Critical Alerts entitlement request. Longest lead item.
3. Scaffold `apps/on-call` and the `packages/db` schema in one PR.
4. Write the rotation resolver and its tests before any HTTP route exists.
5. Recruit the first three design partners while P1 is in progress.
