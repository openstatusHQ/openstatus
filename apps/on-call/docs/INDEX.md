# On-call documentation index

**Status:** Draft
**Last updated:** 2026-12-01

This folder holds the product, design, technical, ingestion, and delivery plans
for the on-call product.

Related design-system rules live at the repository root in `DESIGN.md`.

## Documents

| Document | Scope | Status | Read after |
| --- | --- | --- | --- |
| [`plans/ON-CALL-MVP-PLAN.md`](./plans/ON-CALL-MVP-PLAN.md) | Consolidated MVP plan: product, scope, schedule, sources, pages, Slack audit mirror, mobile, readiness, identity, dashboard, retention, delivery, beta, voice fallback, decisions | Draft | Start here |
| [`plans/README.md`](./plans/README.md) | Archive index for the numbered source plans | Draft | `plans/ON-CALL-MVP-PLAN.md` |
| [`EVENT_SOURCES.md`](./EVENT_SOURCES.md) | Ingestion detail: generic webhook, normalisation, deduplication, severity routing | Draft — detail | `plans/README.md` |
| [`PRD.md`](./PRD.md) | Features, blockers, launch gates, later phases | Superseded | `plans/README.md` |
| [`DESIGN.md`](./DESIGN.md) | Dashboard screens, mobile onboarding, states, accessibility | Superseded | `plans/06-dashboard.md` |
| [`TECH.md`](./TECH.md) | Architecture, data model, page lifecycle, Effect layers | Superseded — data model and lifecycle | `plans/README.md` |
| [`PLAN.md`](./PLAN.md) | Workstreams, phases, sequencing, risks, beta | Superseded | `plans/07-delivery-plan.md` |

## Reading order

1. `plans/ON-CALL-MVP-PLAN.md` — consolidated plan and decision record.
2. `plans/README.md` — archive index for the numbered source plans.
3. `plans/02-schedule-calendar.md` — who is on call.
4. `plans/03-event-sources.md` — how events arrive.
5. `plans/04-escalation-pages.md` — how a page escalates.
6. `plans/05-mobile-and-push.md` — how a phone is reached.
7. `EVENT_SOURCES.md` — ingestion detail behind the event-sources part.
8. `PRD.md`, `DESIGN.md`, `TECH.md`, `PLAN.md` — history only.

`plans/` is the only current planning set. Its schedules are user-defined dated
shifts, not a hidden weekly rotation.

`PRD.md`, `DESIGN.md`, `TECH.md`, and `PLAN.md` are history. Each carries a
superseded banner naming its stale parts. Do not update them. Keep them for the
blocker register, screen inventory, Effect and retry shape, and the risk
register.

`EVENT_SOURCES.md` stays active as detail for `plans/03-event-sources.md`. It
narrows the MVP to generic signed webhooks and excludes OpenStatus monitors as
an on-call event source.

`TECH.md` remains the best reference for the Effect layer map, retry shape, and
claim and lease pattern, even though its data model and page lifecycle are
superseded.

## Locked decisions

| Decision | Choice | Document |
| --- | --- | --- |
| Delivery channel | Native Expo push only | `plans/05-mobile-and-push.md` |
| Responders | User-defined dated shifts with primary and secondary | `plans/02-schedule-calendar.md` |
| Rotation order | No hidden order; user-authored shift series | `plans/02-schedule-calendar.md` |
| Acknowledgement | Any workspace member; records actor and time | `plans/10-acknowledgement-awareness.md` |
| Self-removal | Allowed only with full cover for the window | `plans/02-schedule-calendar.md` |
| Service boundary | `apps/on-call` owns paging; schema stays in `packages/db` | `plans/README.md` |
| MVP event source | Generic signed webhook | `plans/03-event-sources.md` |
| OpenStatus monitors | Not an on-call source in the MVP | `plans/03-event-sources.md` |
| Source instances | Multiple per workspace | `plans/03-event-sources.md` |
| Cross-source correlation | Not in the MVP | `plans/03-event-sources.md` |
| Active page | Fired steps immutable; roster resolved at each step fire | `plans/04-escalation-pages.md` |
| Device readiness | Warn, never block a shift save; terminal failure escalates immediately | `plans/12-device-readiness.md` |
| Identity | NextAuth only; dashboard calls on-call directly; opaque device token | `plans/13-identity-and-access.md` |
| Permissions | Deferred; workspace membership only in the MVP | `plans/11-permissions.md` |
| Hosting | Deferred until a deploy is required | `plans/09-decisions-and-risks.md` |

## Open decisions

| Decision | Where |
| --- | --- |
| Mobile capability set and its four sub-questions | `plans/13-identity-and-access.md` §9 |
| Retention posture and failure handling | `plans/14-retention-and-failures.md` |
| Escalation delay fixed or per policy | `plans/09-decisions-and-risks.md` |
| Multiple devices per user | `plans/09-decisions-and-risks.md` |
| Named provider adapter after generic webhook | `plans/09-decisions-and-risks.md` |
| Permanent iOS ceiling if Critical Alerts is refused | `plans/09-decisions-and-risks.md` |
| Billing gate | `plans/09-decisions-and-risks.md` |
| Beta support owner | `plans/09-decisions-and-risks.md` |
| Audit retention | `plans/14-retention-and-failures.md` |
| Raw payload display | `plans/14-retention-and-failures.md` |

## How to change these documents

- Change the owning document first, then update this index.
- Current planning changes go to `plans/`. `EVENT_SOURCES.md` changes only for
  ingestion detail.
- Do not update `PRD.md`, `DESIGN.md`, `TECH.md`, or `PLAN.md`. They are history.
- Remove an entry from the open decisions table only when the owning document
  records the decision.
- Do not duplicate full requirements here. The index links and summarises only.
