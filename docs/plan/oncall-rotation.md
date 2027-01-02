# Plan: On-Call Schedules & Rotation (Small Teams)

## 1. Executive Summary & ICP Focus

**Target ICP**: Small engineering teams (2–15 engineers) operating inside a single OpenStatus workspace. **One workspace = one team.**

**Explicit non-goals**:
- No multi-team hierarchy, no `team` entity, and no cross-team RBAC.
- No enterprise N-layer priority stacking algebra.
- No complex Opsgenie-style multi-restriction sub-rotation trees.

**Core UX principle — hide PagerDuty complexity**: Small teams repeatedly tell us PagerDuty feels too heavy and configuration-driven for everyday rotations. OpenStatus keeps the underlying engine clean, strict, and deterministic, while **hiding that complexity behind opinionated defaults, plain language, and progressive disclosure** — no layers, no anchor-date or revision jargon, and no multi-step override wizards in the default flow.

**Plan scope**: Strictly focused on **on-call schedules, repeating rotations, Primary & Secondary coverage, first-class shift swaps, short-term step-outs (1–2h), adding members to schedules, and calendar subscriptions (`.ics` / `webcal://`)**, plus wiring schedule resolution into the existing escalation engine seams.

**Out of scope for this plan** (separated so this plan stays crisp; handoff seams are noted below):
- **Mobile push / DND-bypass phone alerting and voice calls** — separate *Personal Contact & Critical Paging* plan.
- **Direct `user` and `schedule` notification delivery** in `apps/workflows/src/outbox/handlers/escalation-delivery.ts` and alert ACK UX — depends on personal contact methods. This plan wires `ScheduleResolver` for `schedule` conditions and validation, and extends `ScheduleResolution` so personal delivery plugs in directly later.
- **Two-way Google Calendar / Outlook OAuth push sync & OOO auto-detection** — Phase 2 enhancement after `.ics` / `webcal://` subscriptions.

---

## 2. Current State of On-Call in OpenStatus

### Feature flag & dashboard surface
- **Feature flag**: Gated under `alerts` in `packages/services/src/features.ts` (`featureWorkspaces.alerts`, overridable via `OPENSTATUS_FEATURES=alerts`).
- **Dashboard `/on-call`** (`apps/dashboard/src/app/(dashboard)/on-call/`):
  - `constants.tsx` defines two tabs today: `Sources` (`/on-call/sources`) and `Escalation paths` (`/on-call/escalation-paths`).
  - `page.tsx` redirects to `/on-call/sources` when `alerts` is enabled, or renders `coming-soon.tsx` (which already pitches *"Rotations, escalation policies and overrides"*).
  - `layout.tsx` wraps children in `AppPage`, `AppHeader`, `Breadcrumb`, `Tabs`, and `AppPageMain`.

### Pure escalation engine (`packages/escalation`)
The v1 escalation engine already contains forward-compatible v2 seams for schedules:
- `notificationTargetSchema` (`packages/escalation/src/schema.ts`) already supports:
  - `{ type: "schedule", scheduleId, layer?: "primary" | "secondary" | "all" }`
  - `{ type: "user", userId, method?: "email" | "sms" | "slack_dm" }`
  - Both currently emit a `deferred_target_type` warning in `packages/escalation/src/validate.ts` and are skipped in `apps/workflows/src/outbox/handlers/escalation-delivery.ts`.
- `conditionSchema` (`packages/escalation/src/schema.ts`) already supports:
  - `{ type: "schedule", scheduleId, predicate: "has_oncall" | "no_oncall" | "has_override" }`
  - Currently emits a `deferred_condition_type` warning and evaluates via `stubScheduleResolver` in `apps/workflows/src/outbox/handlers/escalation-step.ts`.
- `ScheduleResolver` and `ScheduleResolution` live in `packages/escalation/src/conditions.ts` (currently `{ onCallUserIds: number[]; hasOverride: boolean }`).

**Key gaps to close**:
1. `ScheduleResolution` only exposes flat `onCallUserIds` and `hasOverride` — it lacks `primaryUserIds` and `secondaryUserIds` needed for `layer: "primary" | "secondary" | "all"`.
2. `triggerMatchingPaths` in `packages/services/src/alert/lifecycle.ts` calls `matchEscalationTriggers(path.definition, signal)` without passing a `scheduleResolver`.
3. `createEscalationPath` and `updateEscalationPath` (`packages/services/src/escalation/`) validate `channelIds` and `sourceIds` via `assertNotificationsInWorkspace` and `assertAlertSourcesInWorkspace`, but have no `extractScheduleIds` / `assertSchedulesInWorkspace`.
4. `dryRunEscalationPath` (`packages/services/src/escalation/dry-run-path.ts`) only accepts mock `scheduleResponses` and cannot resolve against real workspace schedules.

### Reusable DST-safe time primitives
`packages/escalation/src/time.ts` already implements:
- `WEEKDAYS`, `WorkingHoursWindowLike`
- `isValidTimeZone`, `isValidClockTime`, `parseClockMinutes`
- `getLocalWallClock`, `isInWorkingHours`, `getNextWorkingHoursStart`, `computeWaitUntilSeconds`
- `resolveLocalDateTime` (currently unexported; handles DST spring-forward gaps and fall-back folds accurately)

Exporting `resolveLocalDateTime` from `packages/escalation/src/time.ts` lets `@openstatus/schedule` reuse a single DST-safe time foundation with no circular dependency.

### Users, membership & Slack identity
- `user` (`packages/db/src/schema/users/user.ts`) has `id`, `name`, `firstName`, `lastName`, `email`, `photoUrl` (no `timezone` column yet).
- `users_to_workspaces` (`role`: `owner` | `admin` | `member`) tracks workspace membership.
- `slack_user` (`packages/db/src/schema/slack_users/slack_user.ts`) maps Slack user IDs to workspace `userId`s (usable for optional Slack DM handoff notifications).
- `listMembers` (`packages/services/src/member/list.ts`) currently requires `"admin"` scope — a schedule picker for `incidents:read` / `incidents:write` callers needs a lightweight member summary read (`id`, `name`, `email`, `photoUrl`) without exposing admin-only member management.
- `removeMemberInWorkspace` (`packages/services/src/member/internal.ts`) is the central cleanup hook (OAuth grants, incident commander, Slack mappings) and must also clean up on-call schedules, active/future overrides, and personal calendar feeds.

### Governance, checks & UI conventions
- **Scopes** (`docs/SCOPES.md`): On-call schedules join the existing `incidents:read` / `incidents:write` group (no new scope group). Credential-returning reads require `:write` (matching `getAlertSource` and `getWebhookEndpoint`).
- **Audit logs** (`docs/AUDIT_LOGS.md`): Only `create`, `update`, `delete` verbs; fail-closed via `auditActionSchema` in `packages/db/src/schema/audit_logs/validation.ts`; secret fields are redacted per entity type in `SECRET_FIELDS` in `packages/services/src/audit/redact.ts`.
- **Events** (`docs/EVENTS.md`): Schedules, revisions, overrides, and calendar feeds join *"Audited entities without events"* in v1 (matching `escalation_path`), keeping `pnpm check:events` green.
- **UI** (`docs/DESIGN.md`): Quiet monochrome hairline-led UI using `SectionGroup`, `DetailHeader`, `PropertiesPanel` / `PropertiesInline`, one right `AppPanel` (registered in `APP_PANEL_VIEWS` in `apps/dashboard/src/lib/app-panel-cookie.ts`), and `AppSheetContent` for sheets.

---

## 3. Solving Small-Team Pain Points (Product Design)

Every recommendation from small-team Opsgenie users maps directly to a concrete mechanic:

| User pain point / request | OpenStatus design |
| --- | --- |
| Replacing a week via override makes the covering engineer work two weeks in a row and leaves the other down a week | **Atomic Shift Swap**: paired `kind: "swap"` overrides linked by `swapGroupId` swap two shifts cleanly without shifting anyone else's week |
| Reordering engineers in Opsgenie is painful | **Drag-to-reorder revisions with `effectiveFrom`**: appends a new `oncall_schedule_revision` (defaulting to next handoff) with live before/after preview and immutable history |
| Primary and Secondary on-call engineer | **Single schedule with explicit Primary + Secondary** (`none` \| `offset: +1` \| `offset: -1` \| `custom`), with an automatic Primary ≠ Secondary collision guard |
| Repeating schedules | **Weekly / daily / hourly cadences** in a canonical IANA timezone with DST-safe local handoffs and optional time-of-day restrictions |
| Short-term step-out (1–2h) if backup is available | **One-click Step Out** (`30m`, `1h`, `2h`, custom up to `4h`) with a hard availability check on the covering engineer and one-click **"I'm back"** |
| Adding users to schedule & calendar | **In-app member picker** + **`.ics` / `webcal://` calendar feeds** (personal & schedule-wide) with one-click Google / Apple / Outlook links |
| Confirmation of ACK & DND-bypass phone alerts | Handled in the adjacent *Personal Contact & Critical Paging* plan; `ScheduleResolution` contract keeps that seam clean |

### 3.1 Hiding PagerDuty Complexity (Progressive Disclosure & Defaults)
The data model stays expressive enough to handle real edge cases (DST, immutable history, swaps, restrictions), while the user only sees the simplest version that fits 90% of small teams:

- **Opinionated zero-config defaults**: Creating a schedule requires only a **name** and picking **2+ teammates**. Everything else pre-fills sensibly:
  - Cadence: **Weekly, Monday at 09:00** in the creator's browser timezone.
  - Coverage: **24/7**.
  - Secondary: **Next person in rotation** (`offset: +1`).
- **Two-level progressive disclosure**:
  - **Level 1 (always visible)**: Who is on call right now, the visual calendar, the ordered teammate list, 3 direct click actions on any shift (*Swap*, *Cover*, *Step out*), and 1-click *Add to calendar*.
  - **Level 2 (behind *More options*)**: Daily/hourly/multi-week cadences, active-hours restrictions, a separate Secondary rotation pool, a custom effective date when editing, and raw `.ics` link rotation/token controls.
- **Plain language over PagerDuty jargon**: Internal model names never leak into the UI. Sentences follow `docs/DESIGN.md`:
  - Avoid *Layer*, *Revision*, *Anchor date*, *Restriction window*, *Override priority*, *Swap group*.
  - Show *"Repeats weekly on Mon at 9:00"*, *"Takes effect next Monday"*, *"Bob covers for Alice"*, *"Alice swapped Mon May 4 with Bob"*.
- **Automatic guardrails instead of config toggles**: Instead of asking users to configure edge-case rules, the system enforces them quietly:
  - Auto-prevents `Primary === Secondary` during swaps (and previews the companion adjustment).
  - Auto-blocks *Step out* when no backup engineer is available.
  - Auto-exports `.ics` events as `TRANSP:TRANSPARENT` so on-call shifts never block meeting invites.

| PagerDuty complexity | How OpenStatus hides or eliminates it |
| --- | --- |
| N stacked schedule layers with top-down precedence rules | One schedule with Primary + Secondary; optional active-hours filter tucked under *More options* |
| Separate "Start date / Handoff / Anchor" wizard to set up a rotation | Pick teammates → live 4-week calendar preview defaults to weekly Mon 09:00 |
| Multi-field override modal requiring manual date/time re-entry for both halves of a swap | Click a shift → *Swap*, *Cover*, or *Step out* with pre-filled shift boundaries |
| Reordering engineers forces cloning layers or back-dating shifts | Drag teammates to reorder; silently takes effect at the next handoff (*"Change when this takes effect"* link if needed) |
| Maintaining separate Primary and Secondary schedules that drift apart | Single schedule with automatic *Next person is backup* (`offset: +1`) |
| Manual calendar export setup and free/busy complaints | One-click Google / Apple / Outlook subscribe buttons; events automatically marked *Free* (`TRANSP:TRANSPARENT`) |

### 3.2 Atomic Shift Swaps, Overrides & Non-Destructive Reordering
- **Atomic Shift Swap**: Clicking shift A → *Swap shift* → selecting shift B (e.g., Engineer A's Week 1 ↔ Engineer B's Week 2) creates two paired `kind: "swap"` override rows sharing a `swapGroupId`.
  - Engineer B covers Week 1; Engineer A covers Week 2.
  - Zero back-to-back weeks, zero shift-count deficit, Engineer C's Week 3 untouched.
  - Canceling either half cancels the entire `swapGroupId` atomically.
- **One-way Override**: Still available for sick days, partial-day coverage, or ad-hoc cover where no return swap is expected.
- **Rotation Reordering with `effectiveFrom`**: Drag-to-reorder, add, or remove participants writes a new `oncall_schedule_revision`. In the UI, `effectiveFrom` defaults silently to the next shift handoff (*"Starts next Monday at 9:00"*) with a quiet *"Change when this takes effect"* link for *immediately* or a custom date/time instead of an always-visible timestamp picker. Historical shifts remain immutable, existing future overrides/swaps after `effectiveFrom` stay intact (with a notice banner if any exist after the effective date), and the UI shows a live before/after calendar preview before saving.
- **Permissions**: Any workspace member can edit schedules, swap, override, and step out in the dashboard (matching monitors & escalation paths); API keys require `incidents:write`.
- **Fairness summary**: A compact per-engineer hours/shifts breakdown over the visible window (or trailing 30 days) makes imbalances visible at a glance.

### 3.3 Primary & Secondary On-Call (Zero Drift)
- Every schedule defines:
  - `primary`: required repeating rotation of workspace members.
  - `secondary`: `none` | `offset: +1` (next in primary rotation) | `offset: -1` (previous in primary rotation) | `custom` (independent rotation).
- Maps 1-to-1 to `@openstatus/escalation`'s `layer: "primary" | "secondary" | "all"`.
- **Primary ≠ Secondary invariant**: When swapping shifts on an offset schedule would put the same engineer on both Primary and Secondary (e.g., A is Primary / B is Secondary in Week 1, and A swaps Primary with B's Week 2), `swapShifts` defaults to auto-swapping Secondary too (Week 1 becomes Primary=Bob, Secondary=Alice) inside the same `swapGroupId`. The swap preview shows this adjustment and includes an inline 1-click picker to assign another teammate (e.g., Charlie) or *None* if Alice is completely offline. The pure resolver also defensively deduplicates so nobody holds both Primary and Secondary when another engineer is available.

### 3.4 Repeating Schedules & Time-of-Day Restrictions
- Supported cadences:
  - `weeks` (1–8, default `1`, with weekday + `HH:MM` handoff time).
  - `days` (1–30, with `HH:MM` handoff time).
  - `hours` (4–168, fixed duration).
- Every schedule has a canonical IANA `timezone`. Day/week handoffs compute from civil local calendar dates passed through `resolveLocalDateTime`, so a Monday `09:00` handoff stays `09:00` local time across DST spring-forward and fall-back.
- Optional `restrictions?: WorkingHoursWindow[]` (reusing `@openstatus/escalation`'s window shape, including overnight windows where `start > end`) models business-hours or nights/weekends coverage without multi-layer priority stacking.

### 3.5 Short-Term "Step Out" (1–2h) with Live Availability Guard
- Quick presets (`30m`, `1h`, `2h`, custom up to `4h`) for the currently on-call Primary, with **instant handoff** (no pending accept state in v1) plus immediate email and Slack DM notification and one-click **"I'm back"** early return (truncating `endsAt = now`).
- **Hard availability invariant**: Stepping out is **only** permitted when the covering engineer (`coverUserId`, defaulting to the active Secondary and allowing any available member in the schedule):
  1. Is a member of the workspace.
  2. Satisfies `coverUserId !== callerId`.
  3. Is **not stepped out themselves** anywhere in `[now, endsAt)`.
- Solo schedules or schedules where the backup is already stepped out are blocked with a clear `PreconditionFailedError` explaining why — coverage never silently drops to zero.
- Secondary engineers can also mark a 1–4h unavailable window (stored as a `role: "secondary"`, `kind: "step_out"` row with `userId: null` and `replacedUserId: secondaryUserId`), blocking Primary from stepping out to them during that period.

### 3.6 Adding Users to Schedules & External Calendars
- **In-app schedule assignment**: Workspace member picker with avatars, drag-to-reorder rotation list, quick link to invite missing teammates, and direct click-on-calendar actions (*Override*, *Swap*, *Step out*).
- **External calendar subscriptions (`.ics` / `webcal://`)**:
  - Two feed scopes:
    - **Personal feed**: Aggregates all workspace schedules (*"My on-call shifts"*), includes Secondary shifts by default (toggleable), and is self-service for every workspace member.
    - **Schedule feed**: Shared per schedule (*"All shifts for Schedule X"*).
  - **Timezones**: Dashboard renders timestamps in browser local time; async emails and Slack DMs format timestamps in the **schedule's timezone** (with TZ abbreviation). No `user.timezone` column in v1.
  - Materializes concrete RFC 5545 `VEVENT`s over a rolling window (past 30 days → next 180 days) using the exact same pure resolver — avoiding fragile `RRULE` + `EXDATE` incompatibilities across Google, Apple, and Outlook.
  - Real-world `.ics` details:
    - `TRANSP:TRANSPARENT` so on-call shifts do not mark engineers as *Busy* for meetings.
    - Deterministic `UID`s so calendar clients update events in place rather than duplicating them.
    - Clear `SUMMARY`: `[Primary] Core On-Call` (personal) or `Alice (Primary) — Core On-Call` (schedule).
    - Helpful `DESCRIPTION`: dashboard link, counterpart Primary/Secondary name, and override/swap note.
    - `REFRESH-INTERVAL;VALUE=DURATION:PT1H` and `X-PUBLISHED-TTL:PT1H`, plus `ETag` and `Cache-Control: private, max-age=300`.
  - One-click dashboard actions:
    - **Google Calendar**: `https://calendar.google.com/calendar/r?cid=webcal%3A%2F%2F...`
    - **Apple Calendar / Outlook**: `webcal://...`
    - **Copy URL**, **Download `.ics`**, and **Rotate link**.
  - **Known polling caveat**: Google Calendar polls external `.ics` URLs only every ~12–24 hours. Short-notice swaps, overrides, and step-outs therefore send immediate email / Slack DM notifications, and two-way Google Calendar OAuth push sync is deferred to Phase 2.

---

## 4. Architecture & Package Design

### New pure package: `packages/schedule` (`@openstatus/schedule`)
Zero I/O and zero database imports — runs identically in `packages/services`, `apps/workflows`, `apps/server`, and `apps/dashboard` (powering instant client-side rotation and swap previews):

- `schema.ts` — Zod schemas and normalized types for `ScheduleDefinition`, `RotationConfig`, `SecondaryConfig`, `OverrideRecord`, `ScheduleRevision`, and `ResolvedSegment`.
- `validate.ts` — structural validation + non-blocking warnings (e.g., `< 2` participants when `secondary.mode` is `"offset"`).
- `resolve.ts` — pure point-in-time `resolveScheduleAt(revisions, overrides, at)` and range materializer `materializeScheduleRange(revisions, overrides, from, to)`.
- `fairness.ts` — per-user hours and shift counts computed over materialized segments.
- `swap.ts` — pure swap planner that builds paired swap overrides and detects/resolves `Primary === Secondary` collisions on offset schedules.
- `ics.ts` — RFC 5545 `.ics` serializer (folding, escaping, `TRANSP:TRANSPARENT`, deterministic `UID`s, refresh headers).

**Shared time dependency**: Export `resolveLocalDateTime` from `packages/escalation/src/time.ts` so `@openstatus/schedule` depends on `@openstatus/escalation` for DST-safe clock/weekday helpers with no circular dependency.

### Precedence & resolution algorithm
1. Slice `[from, to)` by revision `effectiveFrom` boundaries (each slice uses the latest revision with `effectiveFrom <= sliceStart`).
2. Within each slice, evaluate base `primary` and `secondary` assignments according to cadence, anchor timestamp, and schedule `timezone`.
3. Intersect base shifts with `restrictions` if defined (reusing `isInWorkingHours` semantics from `@openstatus/escalation`).
4. Overlay active (`deletedAt IS NULL`) `oncall_override` rows per role (`primary`, `secondary`) with deterministic priority:
   - `step_out` > `override` / `swap`
   - Tie-break within the same priority tier by `createdAt DESC, id DESC`.
   - A `role = "secondary"`, `kind = "step_out"` row with `userId = null` marks the Secondary unavailable and resolves Secondary to empty for that slice.
5. Defensively ensure a user does not occupy both `primary` and `secondary` in the same instant when another eligible engineer is available.
6. Coalesce adjacent identical segments cleanly for dashboard timeline rendering and `.ics` export.

---

## 5. Database Schema (`packages/db/src/schema/oncall_schedules/`)

All primary keys use `integer("id").primaryKey({ autoIncrement: true })` (matching the SQLite rowid-reuse rule in `AGENTS.md`).

### 5.1 `oncall_schedule`
| Column | Type | Notes |
| --- | --- | --- |
| `id` | `integer` PK `autoIncrement` | |
| `workspaceId` | `integer` FK → `workspace.id` `cascade` | NOT NULL |
| `name` | `text(256)` | NOT NULL |
| `description` | `text` | nullable |
| `timezone` | `text(64)` | NOT NULL (validated IANA TZ) |
| `enabled` | `integer` (boolean) | NOT NULL, default `true` |
| `createdBy` / `updatedBy` | `integer` FK → `user.id` `set null` | nullable |
| `createdAt` / `updatedAt` | `integer` (timestamp) | NOT NULL |
| `deletedAt` | `integer` (timestamp) | nullable (soft delete) |

- Index: `oncall_schedule_workspace_id_idx` on `(workspaceId)` where `deletedAt IS NULL`.

### 5.2 `oncall_schedule_revision`
| Column | Type | Notes |
| --- | --- | --- |
| `id` | `integer` PK `autoIncrement` | |
| `scheduleId` | `integer` FK → `oncall_schedule.id` `cascade` | NOT NULL |
| `workspaceId` | `integer` FK → `workspace.id` `cascade` | NOT NULL |
| `effectiveFrom` | `integer` (timestamp) | NOT NULL |
| `definition` | `text` (JSON `ScheduleDefinition`) | NOT NULL |
| `createdBy` | `integer` FK → `user.id` `set null` | nullable |
| `createdAt` | `integer` (timestamp) | NOT NULL |

- Index: `oncall_schedule_revision_schedule_effective_idx` on `(scheduleId, effectiveFrom)`.

### 5.3 `oncall_override`
| Column | Type | Notes |
| --- | --- | --- |
| `id` | `integer` PK `autoIncrement` | |
| `workspaceId` | `integer` FK → `workspace.id` `cascade` | NOT NULL |
| `scheduleId` | `integer` FK → `oncall_schedule.id` `cascade` | NOT NULL |
| `kind` | `text` enum (`override` \| `swap` \| `step_out`) | NOT NULL |
| `role` | `text` enum (`primary` \| `secondary`) | NOT NULL |
| `userId` | `integer` FK → `user.id` `cascade` | nullable (covering user; `null` only for `role = "secondary"`, `kind = "step_out"` when marking Secondary unavailable with no replacement — service validation requires non-null for `override`, `swap`, and `primary` `step_out`) |
| `replacedUserId` | `integer` FK → `user.id` `set null` | nullable (required when `kind = "step_out"` and `userId = null` to identify who is unavailable) |
| `swapGroupId` | `text(64)` | nullable (links paired swap rows) |
| `startsAt` / `endsAt` | `integer` (timestamp) | NOT NULL (`endsAt > startsAt`) |
| `note` | `text` | nullable |
| `createdBy` | `integer` FK → `user.id` `set null` | nullable |
| `createdAt` / `updatedAt` | `integer` (timestamp) | NOT NULL |
| `deletedAt` | `integer` (timestamp) | nullable |

- Partial indexes (all `WHERE deletedAt IS NULL`):
  - `oncall_override_schedule_range_idx` on `(scheduleId, startsAt, endsAt)`
  - `oncall_override_schedule_swap_group_idx` on `(scheduleId, swapGroupId)` where `swapGroupId IS NOT NULL`
  - `oncall_override_workspace_user_ends_idx` on `(workspaceId, userId, endsAt)`

### 5.4 `oncall_calendar_feed`
| Column | Type | Notes |
| --- | --- | --- |
| `id` | `integer` PK `autoIncrement` | |
| `workspaceId` | `integer` FK → `workspace.id` `cascade` | NOT NULL |
| `scope` | `text` enum (`user` \| `schedule`) | NOT NULL |
| `userId` | `integer` FK → `user.id` `cascade` | nullable (set when `scope = "user"`) |
| `scheduleId` | `integer` FK → `oncall_schedule.id` `cascade` | nullable (set when `scope = "schedule"`) |
| `token` | `text(64)` UNIQUE | NOT NULL (opaque random token) |
| `includeSecondary` | `integer` (boolean) | NOT NULL, default `true` |
| `createdBy` | `integer` FK → `user.id` `set null` | nullable |
| `lastAccessedAt` | `integer` (timestamp) | nullable |
| `createdAt` / `updatedAt` | `integer` (timestamp) | NOT NULL |

- Unique partial indexes:
  - `(workspaceId, userId)` where `scope = 'user'`
  - `(scheduleId)` where `scope = 'schedule'`

---

## 6. Services, Governance, Member Cleanup & Public Feed Route

### Service package: `packages/services/src/oncall-schedule/`
Exported as `@openstatus/services/oncall-schedule`, gated by `requireFeature(ctx, "alerts")`:

- **Read verbs (`incidents:read`)**:
  - `listSchedules`
  - `getSchedule`
  - `getScheduleTimeline` (materialized segments + fairness summary)
  - `getWhoIsOnCall` (active Primary/Secondary across workspace schedules)
  - `listOverrides`
  - `listSchedulableMembers` (lightweight `{ id, name, email, photoUrl }` summary so `incidents:read` / `incidents:write` callers do not need `admin` scope)
- **Write verbs (`incidents:write`)**:
  - `createSchedule` (enforces a safety cap of **20 active schedules per workspace** while gated under the `alerts` feature flag; plan-tier pricing limits deferred to a later PR)
  - `updateSchedule` (metadata and/or new `oncall_schedule_revision`)
  - `deleteSchedule` (soft delete; **blocks deletion** with `ConflictError` while any active escalation path references the schedule, returning the referencing path IDs and names)
  - `createOverride`
  - `swapShifts` (transactional paired insert with shared `swapGroupId`, plus companion secondary adjustment when needed)
  - `cancelOverride` (soft deletes single row, or full `swapGroupId` for swaps)
  - `stepOut` (enforces availability guard on `coverUserId`; also supports `role: "secondary"` with `userId: null` to mark Secondary unavailable)
  - `endStepOut` (truncates `endsAt = now`)
  - `getOrCreateCalendarFeed` (every workspace member can self-serve their own personal feed in the dashboard; kept on `incidents:write` for API keys because it returns a secret bearer `token`, consistent with `getAlertSource` and `getWebhookEndpoint` in `docs/SCOPES.md`)
  - `rotateCalendarFeedToken` (same self-service personal feed access; `incidents:write` for API keys)
  - `deleteCalendarFeed`

### Public calendar feed route
- Service helper (no `ctx`, mirrors `receiveAlertEvent`): `renderCalendarFeedByToken` in `packages/services/src/oncall-schedule/`.
- Hono route: `apps/server/src/routes/public/calendar.ts` serving `GET /public/on-call/calendar/:token.ics`.
  - Strict token regex validation and per-token rate limiting (mirroring `apps/server/src/routes/ingest/index.ts`).
  - Returns `Content-Type: text/calendar; charset=utf-8`, `ETag`, `Cache-Control: private, max-age=300`, and `304 Not Modified` support.
  - Scrubs token from all logs and Sentry errors.
  - Updates `lastAccessedAt` best-effort.

### Member removal hook
Add `cleanupRemovedMemberFromSchedules` inside `removeMemberInWorkspace` (`packages/services/src/member/internal.ts`):
- Deletes the removed user's personal `oncall_calendar_feed` rows in the workspace.
- Truncates active overrides (`endsAt = now`) and soft-deletes future overrides where `userId = removedUserId`.
- Appends a new `effectiveFrom = now` revision removing the user from active schedules' participant lists without failing downgrade cascades.

### Audit logs, redaction, events & scopes
- Add `oncall_schedule`, `oncall_schedule_revision`, `oncall_override`, and `oncall_calendar_feed` actions to `packages/db/src/schema/audit_logs/validation.ts` (`create` / `update` / `delete` only).
- Add `oncall_calendar_feed: ["token"]` to `SECRET_FIELDS` in `packages/services/src/audit/redact.ts` (it is keyed per entity type, alongside `page_subscriber` and `alert_source`) and add a test case to `packages/services/src/audit/__tests__/no-secrets.test.ts`.
- Update `docs/AUDIT_LOGS.md`, `docs/SCOPES.md`, and `docs/EVENTS.md` (place all four entities under *"Audited entities without events"*).

### Lightweight schedule-change notifications
When an override, swap, or step-out cover assigns a shift to a teammate, send:
- Email via `@openstatus/emails`.
- Optional Slack DM when a `slack_user` mapping exists for that user in the workspace.

This bridges Google Calendar's external `.ics` polling lag so short-notice handoffs are never silent.

---

## 7. Escalation Engine Integration

Exact files and changes:
1. **`packages/escalation/src/conditions.ts`**: Extend `ScheduleResolution` with `primaryUserIds: number[]` and `secondaryUserIds: number[]` (keeping `onCallUserIds` as the deduplicated union).
2. **`packages/escalation/src/schema.ts` & `packages/escalation/src/validate.ts`**:
   - Add `extractScheduleIds(definition)`.
   - Remove the `deferred_condition_type` warning for `schedule` conditions once wired.
   - Keep the `deferred_target_type` warning for `schedule` notify targets until the *Personal Contact & Critical Paging* plan ships.
3. **`packages/services/src/escalation/`**:
   - Add `createDbScheduleResolver` and `assertSchedulesInWorkspace`.
   - Wire `assertSchedulesInWorkspace` into `createEscalationPath` and `updateEscalationPath`.
   - Update `dryRunEscalationPath` to fall back to real workspace schedules at the virtual clock when `scheduleResponses` omits an ID.
4. **`packages/services/src/alert/lifecycle.ts`**: Pass `createDbScheduleResolver` into `matchEscalationTriggers` inside `triggerMatchingPaths`.
5. **`apps/workflows/src/outbox/handlers/escalation-step.ts`**: Wire `createDbScheduleResolver` into `defaultEscalationStepHandlerDeps.scheduleResolver`.
6. **`apps/dashboard/src/components/escalation-paths/condition-editor.tsx`**: Add editing support for `schedule` conditions (`has_oncall`, `no_oncall`, `has_override`).

---

## 8. Dashboard UI Design (Aligned with `docs/DESIGN.md`)

- **Navigation & shell**:
  - Add `Schedules` tab to `apps/dashboard/src/app/(dashboard)/on-call/constants.tsx` in order: **`Schedules` → `Escalation paths` → `Sources`**.
  - Update `apps/dashboard/src/app/(dashboard)/on-call/breadcrumb.tsx` and update `page.tsx` to redirect `/on-call` → `/on-call/schedules`.
  - Add `"oncall-schedule": true` to `APP_PANEL_VIEWS` in `apps/dashboard/src/lib/app-panel-cookie.ts`.
- **List page (`/on-call/schedules`)**:
  - Live *"On call right now"* header strip with contextual **Step out** / **I'm back** action for the signed-in engineer.
  - Schedules `DataTable`.
  - **Create schedule** sheet built on `AppSheetContent` with strict progressive disclosure:
    - *Visible by default (Level 1)*: **Name**, **Teammates** (drag to order), a compact cadence summary (*Weekly · Mon 09:00 · Next person is backup*), and a live client-side 4-week preview powered by `@openstatus/schedule`.
    - *Collapsed under **More options** (Level 2)*: daily/hourly/multi-week cadences, active-hours restrictions, timezone override, and a separate Secondary rotation pool.
- **Detail page (`/on-call/schedules/[id]`)**:
  - `DetailHeader` + `PropertiesInline` + right `AppPanel` containing:
    - `PropertiesPanel`.
    - Inline drag-to-reorder rotation editor that defaults quietly to *"Starts next handoff"* (with a *"Change when this takes effect"* link, live before/after diff preview, and a notice banner if any future overrides/swaps already exist after the effective date).
    - Collapsed *More options* disclosure for cadence, active-hours restrictions, custom start date, and separate Secondary pool.
    - *"Add to calendar"* subscription section (one-click Google / Apple / Outlook links, with raw link copy/rotate tucked neatly inside).
  - Left `DetailMain`:
    - Active coverage banner (current Primary, Secondary, and active step-out / override state).
    - 2-lane (Primary + Secondary) interactive Week / 2-Week / Month calendar with direct click actions on any shift (**Swap**, **Cover**, **Step out**). Swap preview includes an inline 1-click backup picker (auto-swap default, pick another teammate, or *None*) when a Primary/Secondary collision occurs.
    - Compact fairness hours strip.
    - Upcoming overrides/swaps sentence list.
- **API & analytics**:
  - New tRPC router `packages/api/src/router/oncallSchedule.ts` registered in `packages/api/src/edge.ts`.
  - Add schedule analytics events to `packages/analytics/src/events.ts`.

---

## 9. Phased Implementation Plan & Verification

1. **Phase 1 — Pure engine (`@openstatus/schedule`)**
   - Export `resolveLocalDateTime` from `packages/escalation/src/time.ts`.
   - Build `packages/schedule` (`schema`, `validate`, `resolve`, `fairness`, `swap`, `ics`).
   - Exhaustive unit tests covering DST spring-forward/fall-back, leap years, revision boundaries, swap `Primary === Secondary` collision resolution, step-out precedence, and RFC 5545 `.ics` snapshots.
2. **Phase 2 — Schema, services & governance**
   - Drizzle schema + migration in `packages/db/src/schema/oncall_schedules/`.
   - `@openstatus/services/oncall-schedule` verbs, `removeMemberInWorkspace` hook, audit/secret redaction, `docs/SCOPES.md`, `docs/AUDIT_LOGS.md`, `docs/EVENTS.md`.
   - Service integration tests (including member removal, solo step-out rejection, atomic swap cancellation, and `no-secrets.test.ts`).
3. **Phase 3 — Escalation wiring, `.ics` route & notifications**
   - Extend `ScheduleResolution`, wire `createDbScheduleResolver` into `escalation-step.ts`, `lifecycle.ts`, and `dryRunEscalationPath`, and add `assertSchedulesInWorkspace`.
   - Add `GET /public/on-call/calendar/:token.ics` in `apps/server/src/routes/public/calendar.ts` with tests.
   - Add email and optional Slack DM notifications for overrides, swaps, and step-outs.
4. **Phase 4 — tRPC router, Dashboard UI & seeds**
   - Add `packages/api/src/router/oncallSchedule.ts` and register in `edge.ts`.
   - Build `/on-call/schedules`, `/on-call/schedules/[id]`, interactive calendar, swap/override/step-out dialogs, calendar subscription UI, and escalation path `condition-editor.tsx` support.
   - Add dev seed data in `packages/db/src/seed/`.

**Verification commands**:
```sh
pnpm verify
pnpm verify:full
node scripts/verify-test.mjs --filter=@openstatus/schedule
node scripts/verify-test.mjs --filter=@openstatus/escalation
node scripts/verify-test.mjs --filter=@openstatus/services
node scripts/verify-test.mjs --filter=@openstatus/server
```

---

## 10. Resolved Decisions Summary

All design decisions were finalized prior to implementation:

| Area | Decision |
| --- | --- |
| **Schedule model** | Primary + Secondary (auto-offset or custom) + optional active-hours restrictions hidden under *More options* |
| **Swap collision** | Auto-swap Secondary too (`Primary=Bob, Secondary=Alice`) with an inline 1-click backup picker (another teammate or *None*) in the swap preview |
| **Reordering with future overrides** | Keep existing future overrides/swaps intact and show a notice banner if any exist after `effectiveFrom` |
| **Permissions** | Any workspace member can edit schedules, swap, override, and step out (API keys require `incidents:write`) |
| **Step-out handoff** | Instant handoff with live availability guard + immediate email/Slack DM notification; defaults to Secondary, allows any available schedule member; Secondary can mark a 1–4h unavailable window (`userId: null`) |
| **Calendar feeds** | `.ics` / `webcal://` in v1 (Google Calendar OAuth push sync deferred to Phase 2). Personal feed aggregates all workspace schedules with Secondary included by default (toggleable), self-service for every member; schedule feed is shared per schedule |
| **Timezones** | Dashboard renders in browser local time; async emails/Slack DMs format timestamps in the schedule's timezone (with TZ abbreviation); no `user.timezone` column in v1 |
| **Deleting referenced schedules** | Block deletion and list the active escalation paths referencing the schedule |
| **`/on-call` navigation** | `Schedules` → `Escalation paths` → `Sources`; `/on-call` redirects to `/on-call/schedules` |
| **Rollout & limits** | Gated under `alerts` feature flag with a safety cap of 20 schedules/workspace; plan-tier pricing limits deferred to a later PR |
