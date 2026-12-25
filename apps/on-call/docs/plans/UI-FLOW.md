# On-call MVP — UI flow and screen-state plan

**Status:** Draft — design handoff source
**Date:** 2026-12-16
**Companion:** [`ON-CALL-MVP-PLAN.md`](./ON-CALL-MVP-PLAN.md)
**Visual system:** root `docs/DESIGN.md` and shared `@openstatus/ui` components

This file defines the information architecture, page inventory, overlay flows,
state coverage and interaction rules for the on-call MVP. Use it to create
wireframes and UI designs; visual styling is governed by the root design system,
not this file.

---

## 1. Scope and product constraints

- **In MVP:** dashboard surfaces for schedule/coverage, provider webhook event
  sources, pages/acknowledgement, readiness visibility, Slack audit mirror;
  mobile app for onboarding, pages, acknowledgement and device settings.
- **Mobile onboarding visual design is deferred.** Its required flow and states
  are listed here for completeness, but detailed screen design comes later.
- **Access:** any workspace member may view and configure everything, acknowledge
  and resolve. There is no role-gated UI, owner/admin branch, permissions screen
  or role badge.
- **Not surfaced in MVP:** audit-log viewer, retention controls, billing,
  multiple schedules/teams, rotation calculator, raw event payload viewer,
  source OAuth/SDK providers, Slack acknowledge/resolve buttons, per-page Slack
  channels, automatic incident creation, voice fallback.
- **Navigation:** one global sidebar entry **On-call** → `/on-call`. Inside it,
  the section tabs are **Overview · Schedule · Sources · Pages · Slack**.
- **Auth/workspace:** existing dashboard session and `workspace-slug` switcher;
  no new auth screen, workspace selector, or onboarding wizard outside the
  on-call UI.

### 1.1 Screen count

**Dashboard: 8 full-screen screens, 9 route URLs** (create and edit shift share
one screen type).

| # | Screen | Route |
| --- | --- | --- |
| 1 | Overview | `/on-call` |
| 2 | Schedule calendar | `/on-call/schedule` |
| 3 | Shift editor | `/on-call/schedule/new` and `/on-call/schedule/[shiftId]/edit` |
| 4 | Event sources list | `/on-call/sources` |
| 5 | Source detail | `/on-call/sources/[sourceId]` |
| 6 | Pages list | `/on-call/pages` |
| 7 | Page detail | `/on-call/pages/[pageId]` |
| 8 | Slack mirror | `/on-call/slack` |

**Overlays/sheets (not pages): 7**

1. Schedule setup sheet (first-run timezone anchor)
2. Source template picker
3. Shift edit-scope dialog
4. Override create/edit drawer
5. Self-removal wizard
6. Source secret reveal / rotate / revoke dialog
7. “Set up mobile app” instructions sheet

**Mobile: 4 destination types + native notification action**

1. Onboarding flow (sign-in return → permissions → test page → readiness)
2. Home — On-call now
3. Page detail
4. Device settings

Native **Acknowledge** notification action is an OS surface, not a page.
Self-removal sheet and roster tab are conditional on the open mobile capability
choice. Detailed mobile onboarding design is deferred.

---

## 2. Information architecture

```text
Sidebar
└── On-call /on-call
    ├── Overview    /on-call
    ├── Schedule    /on-call/schedule
    │   ├── Shift editor          /on-call/schedule/new, /edit
    │   ├── Edit-scope dialog     (overlay)
    │   ├── Override drawer       (overlay)
    │   └── Self-removal wizard   (overlay)
    ├── Sources     /on-call/sources
    │   ├── Template picker       (overlay)
    │   └── Source detail         /on-call/sources/[sourceId]
    │       └── Secret dialog     (overlay)
    ├── Pages       /on-call/pages
    │   └── Page detail           /on-call/pages/[pageId]
    └── Slack       /on-call/slack
```

Contextual links: Overview warnings → Schedule or Sources; Overview open pages
and mobile notification deep links → Page detail; Sources/detail back to list;
Pages/detail back to list; Schedule/Sources/Pages/Slack section tabs persist.

---

## 3. Timezone display rule

- **All dates and times display in the viewer's current browser/device
  timezone**, converted from stored UTC, with the zone shown beside the time
  (e.g. `14:00–18:00 · Europe/London (your time)`).
- No per-user timezone setting. The browser/device supplies it at render time.
- **Schedule editor inputs** are labeled in the schedule's IANA anchor timezone
  with a **live preview in the viewer's local time** when the two differ. The
  anchor is collected once in the Schedule setup sheet and is read-only after
  creation in MVP.
- Page detail may show a responder's device timezone as display-only metadata;
  it never affects routing, escalation, coverage, quiet hours or delivery.
- Every screen that shows times must show the zone label. Timezone conversion
  does not change shift boundaries, paging instants or who is paged.

---

## 4. First-run setup and global state model

Setup progress is **derived live from persisted data**, not from a separate
wizard state: schedule exists? shifts exist? Readiness device? source status?
test page acknowledged? source active? Slack state? Revisiting is always safe
and partially completed source drafts persist.

```text
Signed-in workspace member
  │
  ├─[0] Workspace (existing; members may be 1)
  │
  ├─[1] Schedule exists (IANA anchor chosen once) ────────────── required
  │        │
  │        ▼
  ├─[2] Coverage shift exists ───────────────────────────────── required for live routing
  │        │        (gaps / missing secondary are visible warnings, not blockers)
  │        │
  │        ├──────────────────────────────┐
  │        ▼                              ▼
  ├─[3] At least one Ready device    [4] Source draft: auth → sample → mapping → routes
  │     (mobile onboarding)               │
  │        │                              │
  │        └──────────────┬───────────────┘
  │                       ▼
  │             [5] Test page sent → acknowledged
  │                       │
  │                       ▼
  │             [6] Source activated
  │                       │
  │                       ▼
  │             [7] Live pages
  │
  └─[Optional] Slack mirror connect / channel — never gates paging
```

### 4.1 Overview setup checklist states

Each step is one row with: **title · status · reason · next action**.

| Step | Required | States | Next action |
| --- | --- | --- | --- |
| Workspace members | implicit | One member → note secondary is optional, link to existing workspace members; multiple → normal | Existing member settings (no on-call invite page) |
| 1. Schedule | Yes | `Not started` → `Created` | Open Schedule setup sheet |
| 2. Coverage | Yes | `No shifts` · `Gap` · `Missing secondary` · `Uncovered upcoming dates` · `Covered` | Create/edit shift |
| 3. Device readiness | Yes for activation | `No device` · `Registered / permission denied` · `DND not granted (Limited)` · `Unreachable` · `Unknown (stale)` · `Ready` | “Set up mobile app” instructions sheet |
| 4. Event source | Yes | `Not created` · `Draft` · `Waiting for sample` · `Mapping incomplete` · `Routes incomplete` · `Draft ready` | Open source detail |
| 5. Test page | Yes | `Blocked (no Ready device)` · `Blocked (sample/routes)` · `Not sent` · `Awaiting acknowledgement` · `Delivery failed` · `Acknowledged` | Send test page / open acknowledgement |
| 6. Activation | Yes | `Blocked` + exact unmet list · `Activating` · `Active` | Activate source |
| Slack mirror | No | `Not connected` · `Connected, no channel` · `Channel saved, disabled` · `Enabled` · `Needs reconnect` | Open Slack page |

**Rules**

- A step is one of: `Not started`, `In progress`, `Blocked`, `Needs attention`,
  `Done`, `Optional`.
- Blockers name the unmet item and link directly to it; for example activation:
  “Valid sample ✓ · Mapping ✓ · Routes ✓ · Ready device ✗ · Test page ack ✗”.
- Required setup steps stay as checklist rows until complete; after all complete,
  the checklist collapses into persistent status cards (Coverage, Readiness,
  Open pages, Source health, Slack). If state regresses (device revoked, zero
  Ready devices, source disabled/credential revoked, Slack scopes lost), the
  relevant warning/card reopens automatically. A coverage gap is always a
  warning, not a “setup incomplete” reset.
- **Locked gating rules:** shift save is allowed with gaps/missing secondary and
  with unready responders after explicit confirmation; source activation requires
  valid sample + mapping/routes + test page acknowledged + at least one Ready
  device in the workspace. Slack is never a gate. Tests page cannot be acked
  without a target with a reachable device.
- Source draft persists on the server; leaving and returning resumes the same
  source detail state.

### 4.2 Walkthrough: nothing configured

1. `/on-call` → no current primary/secondary; checklist with **Create schedule**
   primary action.
2. Schedule setup sheet → choose IANA timezone → save.
3. `/on-call/schedule` empty state → **Create first shift** → shift editor.
4. Save shift (warnings shown; unready responder requires confirmation).
5. Overview shows Step 3 no Ready device → **Set up mobile app** instructions
   sheet → responder completes mobile onboarding.
6. Sources → Add source → template picker → draft source detail → auth setup →
   trigger test notification/sample → preview → mapping → severity routes.
7. Test page → send → awaiting acknowledgement → responder acknowledges →
   acknowledged.
8. Activation gate clears → Activate → active source.
9. Optional Slack connect/channel save/test.
10. Overview becomes the operating view: current primary/secondary, shift end,
    active override sentence, readiness/DND state, open pages with acknowledge,
    warnings, Slack status link.

---

## 5. Screen specifications

### 5.1 Overview — `/on-call`

**Purpose:** answer who is on call now, what is at risk, and what is open.

**Entry points:** sidebar On-call; post-login redirect; workspace switch.

**Regions**

1. **Setup checklist** (first-run/incomplete state) — steps from §4.1.
2. **Current coverage** — primary card, secondary card (or “No secondary”
   warning), shift end in viewer-local time with zone label, active override
   sentence (e.g. “Mei covers primary until 18:00 — Ana returns at 18:00”).
3. **Readiness strip** — readiness and DND state in words for current
   responders; link to calendar/responder badge; no separate device page.
4. **Warnings** — coverage gap, missing secondary, unready/unreachable
   responder, zero Ready devices (blocks source activation), source needs
   attention, Slack needs reconnect (warning only).
5. **Open pages** — triggered/acknowledged pages first; row: severity, title,
   source, paged person(s), age, state; inline **Acknowledge** on triggered rows;
   row opens Page detail.
6. **Status shortcuts** — sources summary, Slack mirror status/last success.

**States**

| State | Treatment | Available actions |
| --- | --- | --- |
| Loading | Page skeleton | — |
| No schedule | Setup checklist, coverage empty | Create schedule |
| Schedule, no shifts | Coverage warning, checklist | Create shift |
| Shift exists, no source | Checklist + coverage | Add source |
| Source draft/incomplete | Checklist progress | Continue source setup |
| No Ready device | Readiness warning; activation/test blockers explained | Set up mobile app |
| Coverage gap / missing secondary | Inline warning card naming date/window; not blocking | Open schedule |
| Active override | Sentence with actor/window; expiry time shown | Open schedule / override |
| No open pages | Calm empty state; warnings remain if present | — |
| Open pages | Open rows; acknowledge inline | Acknowledge, open detail |
| Error | Error message + Retry | Retry |
| Session expired | Existing login redirect with return path | Sign in |

**Does not show:** audit log, role controls, raw payloads, secret values.

---

### 5.2 Schedule calendar — `/on-call/schedule`

**Purpose:** see and author coverage over time.

**Entry points:** On-call section nav; Overview coverage/warnings; shift created.

**Regions**

- Header: view switch (**Calendar** default; Week; List), **New shift**,
  **Request self-removal**.
- Four-week preview calendar (default); shift blocks show primary, secondary,
  readiness badges, override/exception markers; gap/overlap markers.
- List view shares the same data.
- Shift/series detail drawer on click: details, people, readiness status,
  actions Edit / Cancel occurrence / Duplicate / Create override / Self-removal.
- Empty state when no schedule or no shifts.

**Shift creation / editing actions**

| Action | Behaviour |
| --- | --- |
| New shift | Opens Shift editor (new); choose one-time or recurring series |
| Select shift | Opens detail drawer; actions scoped to occurrence/series |
| Edit → this shift / future / series | Opens Edit-scope dialog when applicable; past choices disabled; current shift cannot be silently rewritten — direct to Override |
| Cancel occurrence | Confirmation; exception/gap marker appears |
| Restore exception | Available only where occurrence differs from series |
| Duplicate | Duplicates shift or week with conflict validation |
| Create override | Opens Override drawer |
| Request self-removal | Opens Self-removal wizard; disabled if no current assignment |

**States**

| State | Treatment |
| --- | --- |
| No schedule | Empty state with Create schedule |
| Schedule no shifts | Empty calendar + Create first shift |
| Populated | Calendar/week/list; warnings as markers or inline banners |
| Coverage gap | Gap band/marker with affected date; link to create shift |
| Missing secondary | Badge/warning on shift; not blocking |
| Overlap candidate | Validation error in editor naming conflicts/dates |
| Past occurrence | Read-only history; edit disabled |
| Current shift | Editable only through override; direct rewrite disabled with explanation |
| Exception / override active | Marker on occurrence; override sentence in detail |
| Loading/error | Skeleton/retry |

---

### 5.3 Shift editor — `/on-call/schedule/new` and `/on-call/schedule/[shiftId]/edit`

**Purpose:** create/edit/duplicate one-time or recurring shift with complete
validation before save.

**Regions / fields**

1. **Recurrence** — One time · Every day · Selected weekdays · Every N weeks;
   end date for series; duplicate occurrence note.
2. **Time** — Start date + time; end date + time; inputs labeled in the
   schedule anchor timezone (e.g. `Europe/Lisbon — schedule time`) with live
   preview in viewer-local time when different; DST note that local wall time is
   preserved at the anchor.
3. **Responders** — Primary (required), Secondary (optional); workspace-member
   picker with readiness badge and DND state words; cannot pick same person.
4. **Validation summary** — errors block Save; warnings allow Save with
   confirmation.
5. **Actions** — Save, Cancel, Duplicate (if editing), Delete/Cancel occurrence.

**Validation and warning states**

| Case | Level | Treatment |
| --- | --- | --- |
| Start ≥ end | Error | Inline; Save disabled |
| Start in past | Error | Inline; Save disabled |
| Overlap | Error | Name conflicting shift(s), dates, times; Save disabled |
| Duplicate occurrence | Error | Explain duplicate; Save disabled |
| Primary = secondary | Error | Inline |
| Responder not workspace member | Error | Excluded from picker |
| Missing secondary | Warning | Visible; Save allowed |
| Coverage gap created | Warning | Show resulting gap dates; Save allowed |
| Responder Limited/Unreachable/Unknown | Warning | Explicit confirmation required before save (snapshot recorded) |
| Validation server error | Error | Message + Retry; form retained |
| Save success | Success feedback | Return to calendar or previous view |

---

### 5.4 Event sources list — `/on-call/sources`

**Purpose:** inventory and health of provider webhook event sources.

**Regions:** header with **Add source**; list/table of sources; empty state.

**Columns / row content:** name, provider template, status (`Draft`, `Active`,
`Disabled`, `Activation blocked`), last event time, last successful page time,
test state, warning indicators (auth/validation/duplicates/route miss/source
degraded). Row opens Source detail. Disabled sources remain visible.

**States:** Loading · Empty (“No sources yet” + explanation + Add source) ·
Populated · Error/retry · No raw payload or secret ever listed.

---

### 5.5 Source detail / setup — `/on-call/sources/[sourceId]`

**Purpose:** set up, validate, test, activate and operate one source. One page
with a persistent setup checklist/step rail and sections; drafts persist.

**Header:** name, provider template badge, status (`Draft` · `Inactive` ·
`Active` · `Disabled` · `Blocked`), last event, last successful page, primary
activation toggle/button.

**Sections**

#### A. Setup / authentication

- Endpoint URL (copyable).
- Auth mode guidance per template:
  - **Sentry:** Client Secret in Sentry internal integration verifies
    `Sentry-Hook-Signature`; `Sentry-Hook-Timestamp` freshness note.
  - **Datadog / New Relic:** generated bearer token copied into provider custom
    header (`Authorization: Bearer <secret>`).
  - **Custom:** optional Standard Webhooks signing instructions/copyable sample.
- Secret state: after creation/rotation the secret is shown **once** in the
  reveal dialog; afterwards only “Configured” with **Rotate** and **Revoke**
  actions. Never re-displayed.
- Instruction to trigger a provider test notification or send a signed sample.
- Sample status: `Waiting for sample` / `Sample received` / failure state.
- Explicit failure categories shown (no raw body): 401 auth failure, 401
  replay/stale timestamp, 413 body too large (>1 MiB), 400 bad JSON/missing
  required field/unknown action, 200 duplicate (no new effect), unknown
  severity warning, unmatched resolve note.

#### B. Sample preview and field mapping

- Preview of normalized event: action, event identity, alert identity, mapped
  severity, title, summary, occurred time, received time.
- Required mappings: event identity, alert identity, action, severity, title
  (JSON paths). Optional: summary, occurred time.
- Provider template suggests paths; editable.
- Validation errors: missing required path, invalid path, value too long
  (title > 512 chars, summary > 2 KiB), unsaved changes.
- Never display raw payload.

#### C. Severity and routes

- Provider severity values mapped to critical / major / minor; unknown value
  uses fallback (shown as warning).
- Per internal severity: route to escalation policy (primary then secondary)
  or Do not page.
- Required default route; missing default inline error; route miss counter
  shown.

#### D. Test page

- Send test page button; target selection follows product decision (currently
  self or another member with a reachable device; targeting is an open mobile
  TBD).
- States: `Not sent` · `Blocked — no Ready device` · `Sending` · `Delivery
  failed` · `Awaiting acknowledgement` · `Acknowledged`.
- Clear explanation that activation requires acknowledged test page.

#### E. Activate

- Activation checklist with each requirement marked pass/fail; **Activate**
  disabled until valid sample, mapping/routes complete, test page acknowledged,
  and ≥1 Ready device. Blocked state names unmet items with links.
- `Activating`, success, and failure state.

#### F. Events and errors log

- Tabs/sections: All, Accepted, Duplicates, Warnings, Failures (or simple list
  with result filters).
- Rows: time (viewer-local + zone), kind, result/status, reason, event/alert
  identifiers (as allowed), no raw payload, no source secret.
- States: loading; no events yet; populated; error/retry; disabled-source
  incoming rejections visible.

#### G. Source operations

- Disable/reactivate with confirmation; disabled state explains no pages are
  created and sender receives 410.
- Rotate secret: confirmation → new secret one-time reveal → 24 h grace notice.
- Revoke credential: confirmation → state becomes needs credential/disabled;
  history retained.

**Source detail states summary:** draft incomplete, waiting sample, invalid
sample (each taxonomy category), mapping incomplete/invalid, routes incomplete,
test blocked/pending/failed/acked, activation blocked reasons, active healthy,
active with warnings, disabled, credential revoked, loading/error.

---

### 5.6 Pages list — `/on-call/pages`

**Purpose:** see active work first and acknowledge from a live row.

**Layout:** sections/list: triggered + acknowledged (open) first, resolved after
(or filter `Open` / `Resolved`). Row content: severity, title, source, primary
or paged person(s), age, state (`Triggered`, `Acknowledged`, `Resolved`), and
inline **Acknowledge** on triggered rows.

**States:** loading; no pages ever (“No pages yet”); no open pages with resolved
history; open pages; inline ack `pending → confirmed`; conflict (already
acked/resolved) → refresh row with actor/time; error/retry; resolved rows show
manual/source resolve.

---

### 5.7 Page detail — `/on-call/pages/[pageId]`

**Purpose:** single source of truth for one page's ownership, timeline and
state.

**Regions**

1. **Header** — severity, title, state (`Triggered` / `Acknowledged` /
   `Resolved`), source + alert identity, optional summary, timestamps in viewer
   local with zone.
2. **Actions** — **Acknowledge** (triggered only) and **Resolve** (open); show
   pending/success/failure states; after resolved, show actor/time and no ack
   action; acknowledgement after resolve is a no-op state.
3. **Ownership** — current on-call roster (primary/secondary + active override)
   versus immutable paged roster per step, clearly distinguished (“Paged
   roster” vs “Current roster — not paged yet”).
4. **Timeline** — chronological append-only entries: event received, page
   created, step fired and target, delivery summary (failures/unreachable),
   escalation reason, acknowledged actor/time/surface, resolved (manual/source),
   reopened; test pages marked Test.
5. **Delivery/readiness detail** — summary per step; own device detail for
   viewer; provider-level diagnostics not shown.
6. **Slack mirror state** — not configured / last mirrored / warning / needs
   reconnect; labeled audit copy, never page state.

**States:** triggered unacknowledged (with next escalation timing), acknowledged,
resolved manual/source, resolved then ack attempt no-op, reopen creates a new
page (old detail remains), unreachable step, no active coverage at step,
terminal delivery failure/escalation reason, test page, loading/not found/error,
session expired.

---

### 5.8 Slack mirror — `/on-call/slack`

**Purpose:** connect the one workspace Slack channel audit mirror without
creating another bot install.

**Regions**

1. **Connection** — states:
   - no Slack agent install → explanation of one shared app + **Connect Slack**
     (existing install flow, returns here);
   - existing subscription install → “Connected as <team>” and channel picker
     directly (no reconnect);
   - revoked/missing scopes → **Needs reconnect** + CTA via existing flow;
     channel binding preserved.
2. **Channel** — pick/search or type `#channel`; resolve to channel ID on save;
   cached name + ID shown; invalid states: not found, archived, bot cannot post
   → inline error, no save.
3. **Mirror controls** — enable/disable toggle; send test message; last
   successful mirror time; mirror failure warning (never a delivery failure,
   never blocks paging).
4. **States:** loading; no channel; resolving; saved disabled; enabled; test
   sending/sent/failed; needs reconnect; error/retry. Copy makes clear Slack is
   read-only audit, not paging, and channel rename preserves delivery by ID.

---

## 6. Overlay and sheet specifications

| Overlay | Trigger | Content | States |
| --- | --- | --- | --- |
| Schedule setup sheet | First-run Create schedule; missing schedule | Schedule timezone (IANA searchable select, e.g. existing timezone search pattern), explanation that it anchors authoring/recurrence and display follows viewer's current zone; one schedule per workspace | Loading/resolving; Save disabled until chosen; saving/error; cancel leaves no schedule |
| Source template picker | Add source | Cards/options: Datadog, Sentry, New Relic, Custom — short description of auth method; Name field | Selection; create draft pending/error; cancel |
| Edit-scope dialog | Edit shift/series occurrence | Choices: This shift only · This and future occurrences · Entire series; past/unsupported options disabled with reason; current shift explains Override alternative | Default from context; confirm/cancel |
| Override drawer | Create override from schedule; self-removal creates override | Role (`primary` / `secondary`), person picker with readiness, start/end time in schedule anchor + local preview, note/reason if required; conflict messages name same-role overlap; expiry restores original | Valid; overlap error; saving/error; success |
| Self-removal wizard | Request self-removal button | Step: duration (1–4 h) → cover check (`Checking cover…`, covering responder + window on success, blocked reason/partial cover on failure) → confirm create override | No assignment disabled; partial blocked; success closes with confirmation |
| Secret reveal / rotate / revoke dialog | Source setup or actions | One-time generated secret copy; rotation confirmation + new secret + 24 h grace note; revoke confirmation; after close only Configured | Reveal once; copy feedback; rotate pending/error; revoke pending/error; closed state hides secret |
| Set up mobile app sheet | Overview/readiness warning or blocked activation | Steps: install/open app, browser sign-in handoff, permissions/DND, test page; QR/store placeholder if available | Loading? simple static instructions; close; optional link to docs/device onboarding |

---

## 7. Key user flows

### 7.1 First-run setup (dashboard)

`Overview (no schedule)` → Schedule setup sheet (timezone anchor) → Schedule
empty → Shift editor (create one-time/series; warnings/readiness confirm) →
`Overview` → Set up mobile app sheet → responder completes mobile onboarding →
`Sources empty` → template picker → Source detail draft (auth/instructions →
waiting sample → preview → map → routes → test page → acknowledge) → Activate →
optional `/on-call/slack` → Overview operating view.

No strict forced order: checklist is a guide; users can create a source draft
before setting a schedule or a device. Steps show prerequisites and blockers
honestly; source activation gate remains the only hard setup blocker outside
field validation.

### 7.2 Schedule creation, exception, override, self-removal

`Schedule` → New shift → editor → validation (errors fix; warnings confirm) →
save → calendar marker; select occurrence → detail drawer → edit (scope dialog
unless one-time) → save; cancel occurrence → gap warning; create override →
drawer → save → override marker/sentence; self-removal → wizard → partial cover
blocked OR full cover confirmation → override created; expired override
restores shift automatically with UI reflecting new current roster.

### 7.3 Source setup, activation, operations

`Sources` → Add source → template → draft detail → auth instructions/secret
one-time → trigger provider test or send sample → waiting/error/received preview
→ mapping → severity/routes → test page send → acknowledge → activation
checklist → Activate. Later operations: rotate secret (one-time reveal, grace
notice), revoke, disable/reactivate, inspect event/error log, fix mapping/routes
and re-test.

### 7.4 Live page / acknowledgement / resolve

Incoming event creates page → Overview/Pages show open row + detail timeline
created → notification opens Page detail (mobile/web) → Acknowledge (pending →
server confirmed) → timeline adds actor/time/surface; current roster shows
who acknowledged; escalation stops; resolve manually or by source; late
acknowledgement no-op; new source open creates new page while old stays history.

### 7.5 Slack mirror setup / reconnect

`Slack` → existing install detected (or connect once) → pick/resolve channel →
save → test message → enable. If install revoked/missing scopes → Needs
reconnect → reconnect via existing flow → channel binding retained → resumes.
Mirror failures show warning on Slack and page timeline; page state unaffected.

### 7.6 Mobile responder (flow outline; details later)

Open app → browser sign-in handoff return → notification permission and
Android DND/iOS alert state → test page send/ack → readiness shown in words →
Home shows current shift/pages → notification ack or Page detail ack → Device
settings shows permissions/last delivery/test/revoke. Detailed onboarding
visual design deferred.

### 7.7 Source credential lifecycle

Rotate: confirm → new secret one-time reveal → 24 h grace notice → old accepted
until expiry then rejected. Revoke: confirm → source cannot authenticate and
does not page; UI shows credential state and rotate path; event history kept.

### 7.8 Error/recovery flows

- Request validation/network failure: inline error, form/state retained, retry.
- Session expired: existing sign-in redirect preserving path; return continues.
- Removed member: existing session/route 401/404 handling; no on-call screen.
- Workspace switch: reload all on-call views for new workspace.

---

## 8. State coverage matrix (by flow)

| Flow | Required states covered |
| --- | --- |
| Setup | no schedule / schedule created / no shifts / no device / device registered not Ready / source draft / waiting sample / mapping incomplete / routes incomplete / test blocked / test pending / test acked / activation blocked list / active / Slack optional / regression reopens warning |
| Schedule/editor | loading; no shifts; past; start≥end; overlap conflict names; duplicate; missing secondary warning; coverage gap; unready responder confirmation; saved one-time/series/exception; edit-scope disabled past/current→override; cancel occurrence gap; override overlap error/success; self-removal partial blocked/full success/no assignment |
| Source setup/log | empty list; draft; waiting sample; 401 auth; 401 replay; 413 body; 400 JSON/missing field/unknown action; duplicate 200; unknown severity fallback; unmatched resolve; mapping invalid/missing; route default missing; route miss; test blocked/sending/delivery failed/awaiting/acked; activation blocked reasons/active/disabled; event log empty/populated/filtered; source degraded/warning; secret one-time/rotated/revoked |
| Pages/ack/resolve | list loading/empty/no open/open rows/inline ack pending-confirmed-conflict; detail triggered/acked/resolved/manual-source/test; timeline entries; unreachable/uncovered/no secondary/terminal failure; ack failure network/auth/expired/revoked; ack after resolve no-op; resolve repeated no-op; reopen new page; not found/error |
| Notification/mobile | handoff success/cancel/expired code/invalid redirect; permission not requested/granted/denied; DND missing/granted/limited; test not sent/sending/failed/awaiting/acked; readiness Ready/Limited/Unreachable/Unknown with reasons; token active/expired/revoked; device settings active/revoked; ack pending/confirmed/failed/conflict; offline/no queue; stale >30 days |
| Slack | not connected/connect flow/cancel/error; connected existing install; no channel; resolve pending; invalid not-found/archived/cannot-post; saved disabled/enabled; test sending/sent/failed; last success; needs reconnect (revoked/missing scope); channel renamed; mirror send failure warning |
| Cross-cutting | loading, empty, error+retry, session expired, removed member/no access, not found, workspace switch, offline mutation failure (no optimistic ack), near-live refresh pending decision |

---

## 9. Copy, privacy and design guidance

- Never show raw provider payloads, source signing secrets beyond the one-time
  reveal, phone numbers, push tokens, or provider diagnostics in any screen,
  notification, or screen-reader label.
- Secrets dialog must state “shown once” and “copy now”; closing removes it
  from UI; rotation shows 24 h grace behavior.
- Readiness/DND/permission states use words, not color-only badges: `Ready`,
  `Limited`, `Unreachable`, `Unknown`, with reason.
- Warnings (gap, missing secondary, unready responder, Slack failure, mirror
  reconnect) are visible but never styled as page delivery failures or as
  blocking errors unless the product rule says blocked (activation gate,
  self-removal partial cover, validation).
- Acknowledgement/resolve never optimistic: pending state until server
  confirms; duplicate/conflict states refresh to real actor/time.
- Times always include zone label and use viewer's current timezone; schedule
  editor includes anchor-zone label + local preview.
- Use existing `@openstatus/ui` primitives and root `docs/DESIGN.md`; do not
  fork shared primitives into on-call.

---

## 10. Open decisions affecting UI

1. **Near-live refresh:** polling interval/live update for Overview, Pages,
   Source events, Slack status not yet chosen.
2. **Test page target:** self vs another responder (mobile TBD); Source detail
   Test page section depends on it.
3. **Mobile capability set:** A / B / C and sub-questions decide resolve action
   on mobile, roster placement (home vs tab), test page targeting, self-removal
   in mobile.
4. **Schedule timezone edit:** read-only after creation in MVP per approved
   timezone rule; editing remains post-MVP.
5. **External app installation entry:** store links/QR/deep link copy not
   defined yet; `Set up mobile app` sheet uses placeholders until mobile build
   resolves distribution.
6. **Mobile onboarding detailed design:** deferred to a later design pass; flow
   steps/states are specified here for continuity.

---

## 11. Traceability to plan

- §3 schedule/coverage/recurrence/overrides/self-removal → Schedule calendar,
  Shift editor, Edit-scope, Override drawer, Self-removal wizard.
- §4 event sources and auth modes → Sources list, Source detail sections,
  Template picker, Secret dialog, Event log.
- §5/§6 pages/acknowledgement/audit visibility → Pages list, Page detail,
  Timeline, acknowledgement states; no audit UI.
- §7/§8/§9 mobile/readiness/identity → Mobile destinations, Set up mobile app
  sheet, Overview readiness strip, calendar badges, activation gate; mobile
  onboarding detail deferred.
- §10 dashboard scope and §10.4 required states → all dashboard screens/state
  matrices above.
- §2.7 Slack mirror → Slack page, page detail mirror state, warning states.
- §12 retention/security → no secrets/raw payloads; audit/retention not surfaced.
