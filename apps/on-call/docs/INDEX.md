# On-call documentation index

**Status:** Draft
**Last updated:** 2026-12-16

This folder holds the product, design, technical, ingestion, and delivery plans
for the on-call product.

Related design-system rules live at the repository root in `DESIGN.md`.

## Documents

| Document | Scope | Status | Read after |
| --- | --- | --- | --- |
| [`plans/ON-CALL-MVP-PLAN.md`](./plans/ON-CALL-MVP-PLAN.md) | Consolidated MVP plan and decision record: product, scope, schedule, provider webhook sources, pages, Slack audit mirror, readiness, identity, dashboard, retention, delivery, beta, voice fallback, decisions, mobile app TBD questions | Draft | Start here |
| [`EVENT_SOURCES.md`](./EVENT_SOURCES.md) | Ingestion detail: provider webhook auth modes, normalisation, deduplication, severity routing | Draft — detail | `plans/ON-CALL-MVP-PLAN.md` |
| [`plans/README.md`](./plans/README.md) | Archive index for the numbered source plans | History | `plans/ON-CALL-MVP-PLAN.md` |
| [`PRD.md`](./PRD.md) | Features, blockers, launch gates, later phases | Superseded | `plans/ON-CALL-MVP-PLAN.md` |
| [`DESIGN.md`](./DESIGN.md) | Dashboard screens, mobile onboarding, states, accessibility | Superseded | `plans/06-dashboard.md` |
| [`TECH.md`](./TECH.md) | Architecture, data model, page lifecycle, Effect layers | Superseded — data model and lifecycle | `plans/ON-CALL-MVP-PLAN.md` |
| [`PLAN.md`](./PLAN.md) | Workstreams, phases, sequencing, risks, beta | Superseded | `plans/ON-CALL-MVP-PLAN.md` |

## Reading order

1. `plans/ON-CALL-MVP-PLAN.md` — consolidated plan and decision record.
2. `EVENT_SOURCES.md` — ingestion detail behind the event-sources part.
3. `plans/README.md` — archive index for the numbered source plans (history only).

`plans/` is the only current planning set. Its schedules are user-defined dated
shifts, not a hidden weekly rotation.

`PRD.md`, `DESIGN.md`, `TECH.md`, `PLAN.md`, the numbered `00`–`14` plans, and
`plans/README.md` are history. Each carries a superseded/consolidated banner
naming its stale parts. Do not edit their bodies; the only allowed history edit
is extending the known-stale list in `TECH.md`'s superseded banner. Keep them
for the blocker register, screen inventory, Effect/retry shape, and risk
register.

`EVENT_SOURCES.md` stays active as detail for the consolidated plan's event
source section. It covers generic webhook sources with provider-compatible auth
modes and excludes OpenStatus monitors as an on-call event source.

## Locked decisions

| Decision | Choice | Where |
| --- | --- | --- |
| Team / responders | One team, one schedule; dated shifts with primary and secondary; no hidden rotation order | `plans/ON-CALL-MVP-PLAN.md` §1, §3 |
| Implementation | Dashboard-only: `apps/dashboard` UI + `packages/api` tRPC + `packages/services` mutations + `packages/db` schema; all async work in `apps/workflows` outbox lanes + `SCHEDULED_TASKS`; no separate app/HMAC | §2.8 |
| Deployment | Existing dashboard + `apps/workflows` infrastructure; no new deployable | §2.8 |
| MVP event source | Generic webhook event source with provider auth modes: Sentry hex HMAC raw body, Datadog/New Relic bearer header token, optional Standard Webhooks | §4.1, §4.8 |
| Provider setup | Datadog / Sentry / New Relic templates are UI presets (auth instructions + suggested mapping + sample); no runtime OAuth/SDK adapters | §4.1, §4.3 |
| OpenStatus monitors | Not an on-call source in the MVP | §4.1 |
| Source instances | Multiple per workspace; no cross-source correlation | §4.1, §4.2 |
| Source identity and limits | Event + alert identity are payload JSON-path mappings; 1 MiB body; title 512, summary 2 KiB | §4.4, §4.8 |
| Source credential | Shown once; 24 h rotation grace; `secret` / `previous_secret` / expiry columns | §4.8, §12.1 |
| Acknowledgement | Any workspace member; records actor, time, surface; resolve never reopens | §5.5, §6 |
| Self-removal | Allowed only with full cover for the window | §3.9 |
| Active page | Fired steps immutable; roster resolved at each step fire; no automatic transfer | §5.9 |
| Escalation timer | Persisted `next_escalation_at` + delayed `oncall.escalation` outbox row (`delaySeconds: 300`, `deadlineSeconds: 120`), workflows `oncall` lane (`pollMs: 1000`) + minute safety sweep; no Cloud Tasks/cron paging | §2.8, §5.3 |
| Slack mirror | Read-only audit mirror; one channel per workspace; generic outbox kind `oncall.slack.mirror` (deadline 300 s, retention 30 d, backoff 5/60); DB anchors; handler in `apps/workflows` | §2.7 |
| Slack bot | One shared `slack-agent` install for subscriptions and on-call; channel stored by ID + team; no second bot/reconnect | §2.7, §10.2.7 |
| Retention | Posture B (balanced); raw payload never stored; normalized events 90 d; audit 180 d; mirror outbox 30 d; dead letters 90 d exception | §12 |
| Identity | Auth.js v5 (`next-auth` 5 beta) in `apps/dashboard` is the only workspace-member identity source; `apps/status-page` viewer auth is separate | §9.1, §9.2 |
| Dashboard access | tRPC `protectedProcedure` resolves session + `workspace-slug` cookie via `resolveActiveWorkspace`; no browser on-call token, no HMAC | §9.3 |
| Permissions | Deferred; workspace membership only in the MVP; role column never read | §11 |
| Voice fallback | Beta window; delivery only, no DTMF acknowledgement | §15.1 |
| Mobile app | In MVP; platform/third-party dependencies handled while building the app; open build questions in §16.3 | §7, §16.3 |
| Hosting | Existing dashboard + workflows infrastructure; no new deployable | §2.8 |

## Open decisions

| Decision | Where |
| --- | --- |
| Mobile app build questions (capability set, devices, resolve, roster, test page, self-removal reason, offline ack, Android full-screen intent, iOS ceiling, app location, Expo push client, handoff/deep links, external setup) | `plans/ON-CALL-MVP-PLAN.md` §16.3 (in MVP, close while building) |
| Retention senior sign-off (senior platform engineer + security) | `plans/ON-CALL-MVP-PLAN.md` §12.11 (pre-beta gate) |
| Raw payload display | `plans/ON-CALL-MVP-PLAN.md` §15.2 |
| Auto-resolve timeout | `plans/ON-CALL-MVP-PLAN.md` §15.2 |
| Escalation delay configurability | `plans/ON-CALL-MVP-PLAN.md` §15.2 |
| First named provider runtime adapter | `plans/ON-CALL-MVP-PLAN.md` §15.2 |
| Billing gate | `plans/ON-CALL-MVP-PLAN.md` §15.2 |
| Beta support owner | `plans/ON-CALL-MVP-PLAN.md` §15.2 |
| Slack levels 2 and 3 | `plans/ON-CALL-MVP-PLAN.md` §15.2 |
| Voice provider and DTMF | `plans/ON-CALL-MVP-PLAN.md` §15.2 |

## How to change these documents

- Change the owning document first, then update this index.
- Current planning changes go to `plans/ON-CALL-MVP-PLAN.md`. `EVENT_SOURCES.md`
  changes only for ingestion detail.
- Do not edit the bodies of `PRD.md`, `DESIGN.md`, `TECH.md`, `PLAN.md`, the
  numbered `00`–`14` plans, or `plans/README.md`. They are history. The only
  exception is extending the known-stale list in `TECH.md`'s superseded banner.
- Remove an entry from the open decisions table only when the owning document
  records the decision.
- Do not duplicate full requirements here. The index links and summarises only.
