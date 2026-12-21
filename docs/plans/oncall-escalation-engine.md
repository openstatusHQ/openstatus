# On-Call Escalation Engine

## Context

We are building OpenStatus's on-call escalation engine: a durable, Zapier-like action runner that turns a trigger into an ordered sequence of notifications, waits, conditional branches, bounded loops, and termination steps. Both humans and agents must be able to read, author, validate, simulate, and diff escalation paths effortlessly.

Facts established during codebase exploration:

- **`@openstatus/outbox` (`packages/outbox`)** already provides durable, Turso/SQLite-backed delayed jobs (`delaySeconds`), per-entity ordering (`orderingKey`), idempotency (`dedupKey`), exponential retry with deadlines, dead-lettering, retention, and atomic cancellation by subject (`cancel(tx, { subjectKey })`). No new queue or scheduler infrastructure is required.
- **`apps/workflows`** already hosts the outbox runtime (`apps/workflows/src/outbox/index.ts`, started in `apps/workflows/src/serve.ts`) and bundles pure-TS workspace packages via `tsdown` (`apps/workflows/tsdown.config.ts`). Only native addons and packages reading files via CJS `__dirname` need side-car externals.
- **`packages/services`** owns every workspace-scoped mutation (`requireScope`, `emitAudit`, `emitEvent`), guarded by `pnpm check:scopes`, `pnpm check:audit-logs`, `pnpm check:events`, and the `openstatus/services-*` oxlint rules.
- **Notification providers (`packages/notifications/*`)** currently require `monitor: Monitor` in `NotificationContext` (`packages/notifications/base/src/types.ts`). Trigger-agnostic escalations need a monitor-independent `sendEscalation` entrypoint across all 13 providers (`discord`, `email`, `google-chat`, `grafana-oncall`, `ms-teams`, `ntfy`, `opsgenie`, `pagerduty`, `slack`, `sms`, `telegram`, `webhook`, `whatsapp`).
- **Single-migration rule** (`scripts/check-migrations.mts`): a PR may add at most one Drizzle SQL migration file in `packages/db/drizzle`.
- **SQLite rowid reuse**: tables referenced by audit logs or outbox keys must use `integer("id").primaryKey({ autoIncrement: true })`, and delivery handlers must verify `workspaceId` (and provider/type where applicable) when loading referenced entities.
- **`apps/workflows` env handling**: tests share `process.env`; resolve config once at module scope and inject dependencies rather than mutating `process.env` mid-test.
- **Sibling plan — Inbound Alert Sources**: Inbound webhook ingestion (Alertmanager, Grafana, Sentry, CloudWatch, Zapier/n8n/Make, native), firing-alert deduplication (`unique (source_id, dedup_key) WHERE status = 'firing'`), source URLs, and the `alert_action` link table live entirely in the separate **Inbound Alert Sources** plan (`alert_source`, `alert_event`, `alert`, `alert_action`, `ingest` worker lane, and `{ type: "alertSource"; sourceId; userId? }` actor). This plan focuses strictly on the escalation engine — `escalation_run` stores no source identity columns and no alert-level dedup key.
- **Effect 4.1.7 in the repo**: `effect@4.1.7` is already catalog-pinned in `pnpm-workspace.yaml` (with `msgpackr-extract` disabled so it runs on its pure-JS path) and used across `packages/services`, `packages/status-fetcher`, `apps/workflows`, and `apps/external-status`. Per `docs/adr/0002-use-effect-for-retry-policies.md`, Effect is scoped strictly to I/O retry/timeout boundaries (not `Context.Service`, `Layer`, or general programming style). Therefore `@openstatus/escalation` stays pure, dependency-light TypeScript (`zod` only — browser-safe for future dashboard validation, `toGraph()`, and preview), while `apps/workflows` uses `Effect.tryPromise` + `Effect.timeoutFail` strictly at the delivery and schedule-resolver I/O boundaries.

---

## Decisions (interviewed & confirmed)

| Decision | Choice |
| --- | --- |
| Package location | New pure-TS package `packages/escalation` (`@openstatus/escalation`), called from `packages/services/src/escalation` and `apps/workflows`. |
| Trigger model (v1) | Pure trigger-agnostic engine + generic trigger API (`triggerEscalation`). Inbound alert sources (sibling plan), monitor alerts, and declared incidents wire into it in Phase B. |
| Severity scale | Align severity vocabulary with the inbound alert / incident scale (`"critical" \| "major" \| "minor" \| "info"` — stored as text for forward compatibility). Source URLs and provider labels stay in `alert` / `attributes` rather than dedicated columns on `escalation_run`. |
| Feature flag | Gate workspace-scoped escalation verbs behind `requireFeature(ctx, "oncall")` in `packages/services/src/features.ts` (matching the inbound-alert convention; enabled in dev, self-hosting, and tests via `OPENSTATUS_FEATURES`). |
| Notification targets (v1) | Existing workspace `notification` channels now (`type: "channel"`), behind a pluggable discriminated union (`channel \| user \| schedule`) so users and on-call schedules drop in cleanly later. |
| Action primitives | `notify`, `wait` (duration string, e.g., `"5m"`), `wait_until` (defer until next working-hours window, optional `maxWait`), `branch` (multi-branch `cases` with `when` / `then` / `else`), `repeat` (bounded loop with optional pre-check `stopWhen` guard), `end` (optional early termination; falling off root `steps` already completes the run). |
| Unified AST discriminator & casing | Steps, conditions, and notification targets all discriminate on **`type`** (never mixing `type` and `kind`) so agents never guess the wrong key. Object keys and field paths use **`camelCase`**; enum, `type`, and operator values use **`snake_case`**. |
| Loop semantics | Structured `repeat` block only (no `goto` / `restart_path`; whole-path loops wrap root steps in `repeat`). |
| Run state machine & live state | `acknowledge` always stops escalation and cancels pending outbox rows (`running → acknowledged`); acknowledged runs can still transition to `resolved` or `canceled` (`running → acknowledged → resolved`). A single unified `field` condition evaluates the current effective state (`severity`, `elapsedSeconds`, `attributes.*` overlaid with live updates) plus immutable `trigger.*` snapshot fields (no separate `attribute` vs `live_state` split). |
| Trigger deduplication | Optional `idempotencyKey` only (exact request dedup, unique per workspace forever). Active alert-level deduplication lives in `alert` (`unique (source_id, dedup_key) WHERE status = 'firing'`). |
| Delivery failure policy | Fail-open with async fan-out: record `delivery_failed` and dead-letter broken channels, while the escalation path keeps advancing to subsequent `wait` / `notify` steps. |
| Lifecycle notifications | Explicit `notify` steps only in v1 — acknowledging or resolving halts the run and records timeline events without auto-sending follow-up notifications. |
| Notification channel coverage | All 13 existing providers in `packages/notifications/*` implement `sendEscalation` in v1 (plus an escalation email template in `@openstatus/emails`). |
| Working hours | Single `workingHours` field on `working_hours`/`wait_until` accepting **either** a named key from root `workingHours: Record<string, { timezone?, windows }>` **or** an inline `{ timezone?, windows }` object (self-contained for humans/agents, zero duplicate `windows` drift, clean JSON Schema `anyOf`, zero extra DB tables in v1). |
| Condition families (v1) | Three unified families supported in the engine: (1) `working_hours` (inherits optional root `timezone`, local weekday DST-safe overnight math), (2) `field` (current effective state + full immutable `trigger.*` snapshot + `loop.*` context, flat dotted-key lookup under `attributes.*`, validated operator/value pairs, strict `false` on missing fields except `not_exists`), (3) `schedule` (kept in schema/example for forward compatibility; delegates to injectable plain TS `ScheduleResolver` interface with an explicit v1 stub adapter and emits a non-blocking validation warning in v1). |
| Path representation & agent surface | Versioned structured recursive AST (`schemaVersion: 1`) with optional auto-assigned IDs (`normalizeEscalationPath()`) + duration strings (`"5m"`, `"3d"`) + Zod 4 `z.toJSONSchema()` + `describeEscalationPath()` Markdown outline + `explainRunTrace()` timeline renderer + `simulateEscalationPath()` dry-run simulator + `toGraph()` canvas projection. |
| Effect usage & boundaries | `@openstatus/escalation` has **zero Effect dependency** (`zod` only, injectable `now: Date`, plain TS `ScheduleResolver` interface, plain `async`/`Promise` APIs) — compliant with `docs/adr/0002-use-effect-for-retry-policies.md` and browser-safe for future dashboard UI. `apps/workflows` uses `effect@4.1.7` (`Effect.tryPromise` + `Effect.timeoutFail`) strictly for I/O timeout/classification boundaries in outbox handlers. Keep **Zod 4** for AST & outbox schemas (required by `@openstatus/outbox` `defineKind` & `drizzle-zod`), **`@openstatus/outbox`** for durable waits & fan-out, and **plain `async`/`Promise`** signatures on `packages/services/src/escalation` verbs. |
| Durability & waits | `@openstatus/outbox` two-kind pattern (`escalation.step` + `escalation.delivery`), zero new infrastructure. |
| `apps/workflows` boundary | Outbox workers + `failStaleEscalationRuns` safety-net cron only (no `/escalation/*` HTTP routes in `apps/workflows`; callers use `@openstatus/services/escalation` directly, and Phase D exposes ConnectRPC/MCP via `apps/server`). |
| Polling & retention | `pollMs: 5_000` on `escalations` (matching `alerts`, `fanout`, `webhooks`), `failStaleEscalationRuns` cron sweep mirroring `handleWebhookStaleDeliveriesCron`, and indefinite retention for `escalation_run` / `escalation_run_event` in v1 (outbox rows prune at 30 days). |
| Scope / Audit / Events | Joins existing `incidents` scope group (`incidents:read` / `incidents:write` in `docs/SCOPES.md`); audited entities `escalation_path` (`create`/`update`/`delete`) and `escalation_run` (`create`/`update`) in `docs/AUDIT_LOGS.md`; listed under "Audited entities without events" in `docs/EVENTS.md` for v1. |
| Deliverable scope | Core backend vertical slice: engine package + DB schema/migration + services + notification `sendEscalation` + workflows/outbox runtime + unit & integration tests. Dashboard builder UI, schedules/rotations, monitor/incident wiring, and public API/MCP exposure are follow-up phases. |

---

## Human- & Agent-Friendly Escalation Path Format

### Why a structured recursive AST beats a flat node+edge graph

| Property | Structured AST (`steps: EscalationStep[]`) | Flat graph (`nodes[] + edges[]`) |
| --- | --- | --- |
| Top-to-bottom readability | Reads like code / incident.io's escalation tree | Requires mentally reconstructing control flow |
| Structural validity | Impossible to create orphan nodes, dangling edges, or unstructured `goto` cycles | Needs full graph-reachability & cycle checks |
| Agent authoring & editing | Easy to generate, validate, patch, and diff without layout coordinates | Brittle edge-rewiring and coordinate noise |
| Visual UI support | Derived deterministically via `toGraph(definition)` | Native, but leaks layout into the domain model |

Every node accepts an optional, human- and agent-readable `id` string (e.g., `"notify-primary"`, `"check-hours"`) so validation errors, runtime trace events, and UI highlights point at recognizable steps. Any omitted step or case `id` is deterministically auto-assigned on save by `normalizeEscalationPath()`.

### Complete Example (`schemaVersion: 1`)

```json
{
  "schemaVersion": 1,
  "timezone": "Europe/Paris",
  "workingHours": {
    "eu-biz": {
      "windows": [
        { "days": ["mon", "tue", "wed", "thu"], "start": "09:00", "end": "18:00" },
        { "days": ["fri"], "start": "09:00", "end": "16:00" }
      ]
    }
  },
  "steps": [
    {
      "id": "notify-primary",
      "type": "notify",
      "label": "Notify primary channel",
      "targets": [{ "type": "channel", "notificationId": 101 }],
      "urgency": "high",
      "message": "[{{severity}}] {{title}}"
    },
    {
      "type": "wait",
      "duration": "5m"
    },
    {
      "id": "check-hours",
      "type": "branch",
      "label": "Check working hours and severity",
      "cases": [
        {
          "label": "Business hours & critical",
          "when": {
            "type": "all",
            "conditions": [
              { "type": "working_hours", "workingHours": "eu-biz" },
              {
                "type": "field",
                "path": "severity",
                "op": "in",
                "value": ["critical", "major"]
              }
            ]
          },
          "then": [
            {
              "id": "notify-war-room",
              "type": "notify",
              "label": "Alert war room",
              "targets": [{ "type": "channel", "notificationId": 202 }],
              "urgency": "high",
              "title": "[L2] {{title}}"
            },
            {
              "id": "check-oncall-available",
              "type": "branch",
              "label": "Primary schedule covered?",
              "cases": [
                {
                  "label": "Schedule has on-call",
                  "when": {
                    "type": "schedule",
                    "scheduleId": 7,
                    "predicate": "has_oncall"
                  },
                  "then": [
                    {
                      "id": "repeat-nudge",
                      "type": "repeat",
                      "label": "Re-notify up to 3 times unless downgraded to minor",
                      "maxIterations": 3,
                      "stopWhen": {
                        "type": "field",
                        "path": "severity",
                        "op": "eq",
                        "value": "minor"
                      },
                      "steps": [
                        {
                          "id": "notify-repeat",
                          "type": "notify",
                          "label": "Follow-up alert",
                          "targets": [{ "type": "channel", "notificationId": 101 }],
                          "urgency": "high",
                          "message": "Follow-up #{{loop.iteration}}/{{loop.maxIterations}}: [{{severity}}] {{title}}"
                        },
                        {
                          "type": "wait",
                          "duration": "10m"
                        }
                      ]
                    }
                  ]
                }
              ],
              "else": [
                {
                  "id": "notify-fallback",
                  "type": "notify",
                  "label": "Notify fallback channel",
                  "targets": [{ "type": "channel", "notificationId": 303 }],
                  "urgency": "high"
                },
                {
                  "type": "end",
                  "reason": "Escalated to fallback channel"
                }
              ]
            }
          ]
        }
      ],
      "else": [
        {
          "id": "wait-next-biz-hours",
          "type": "wait_until",
          "workingHours": "eu-biz",
          "maxWait": "3d"
        },
        {
          "id": "notify-after-hours",
          "type": "notify",
          "label": "Notify team at start of business hours",
          "targets": [{ "type": "channel", "notificationId": 404 }],
          "urgency": "low"
        }
      ]
    }
  ]
}
```

> `end` is only needed for early termination inside a `branch` or `repeat` body (like the fallback stop above). Exhausting the root `steps` array completes the run automatically.
> `schedule` conditions (and `user`/`schedule` targets) remain in the schema and example for forward compatibility; in v1 they are stubbed and emit a non-blocking validation warning.

### Markdown Output from `describeEscalationPath(definition, labels?)`

*(Shown after `normalizeEscalationPath()` assigns missing step IDs such as `wait-1`, `wait-2`, `end-1`.)*

```markdown
# High-urgency incident
Default timezone: `Europe/Paris`
Working hours:
- `eu-biz`: Mon–Thu 09:00–18:00, Fri 09:00–16:00 (Europe/Paris)

1. **Notify primary channel** (`notify-primary`) — high urgency → #ops-primary (slack, #101) (`[{{severity}}] {{title}}`)
2. **Wait 5m (300s)** (`wait-1`)
3. **Branch** (`check-hours`):
   - **When** all of (working hours `eu-biz`: Mon–Thu 09:00–18:00, Fri 09:00–16:00 Europe/Paris; `severity` in `["critical","major"]`):
     1. **Alert war room** (`notify-war-room`) — high urgency → #war-room (slack, #202) (title: `[L2] {{title}}`)
     2. **Branch** (`check-oncall-available`):
        - **When** schedule **Primary** (#7) has someone on-call *(stubbed in v1 — always false)*:
          1. **Repeat up to 3×** (`repeat-nudge`) stop when `severity == "minor"`:
             1. **Follow-up alert** (`notify-repeat`) — high urgency → #ops-primary (slack, #101) (`Follow-up #{{loop.iteration}}/{{loop.maxIterations}}: [{{severity}}] {{title}}`)
             2. **Wait 10m (600s)** (`wait-2`)
        - **Else**:
          1. **Notify fallback channel** (`notify-fallback`) — high urgency → #fallback (pagerduty, #303)
          2. **End** (`end-1`) — Escalated to fallback channel
   - **Else**:
     1. **Wait until** working hours `eu-biz` (max 3d / 259,200s, then continues) (`wait-next-biz-hours`)
     2. **Notify team at start of business hours** (`notify-after-hours`) — low urgency → #after-hours (email, #404)
```

### Visual Graph Projection (`toGraph`)

`toGraph(definition)` walks the AST and returns a deterministic `{ nodes, edges }` structure (node `id`, `type`, `label`, `depth`, `parentId`, `edgeLabel`, `conditionSummary`) ready for a future React Flow dashboard builder without storing layout coordinates in the database.

---

## Phase 1 — Pure Engine Package (`packages/escalation`, `@openstatus/escalation`)

### Package Constraints

- **Dependencies**: `zod` only. Zero `effect`, zero DB, zero Hono, zero network or Node-only SDKs — safe to import in Node, Edge, and the dashboard browser bundle.
- **Timezones & DST math**: Use standard `Intl.DateTimeFormat(..., { timeZone, weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(...)` via a small, well-tested helper (`src/time.ts`). For overnight windows, compute `prevWeekday` via cyclic local weekday math `(weekdayIndex + 6) % 7` — never `nowMs - 86_400_000`, which breaks on 23-hour DST spring-forward days.
- **Bundling**: Pure ESM TS; `tsdown` in `apps/workflows` bundles it inline with no native addons or side-car externals.

### File Layout

```text
packages/escalation/
├── package.json
├── tsconfig.json
├── vitest.config.ts
└── src/
    ├── index.ts         # public barrel export (plain TS / Promise API)
    ├── schema.ts        # Zod 4 schemas, TS types & z.toJSONSchema()
    ├── errors.ts        # ScheduleResolutionError (plain Error subclass)
    ├── time.ts          # IANA validation, duration parsing/formatting, local wall-clock parts & next-window-start calculation
    ├── path.ts          # shared safe dot-path resolver (flat dotted-key lookup under attributes.*)
    ├── normalize.ts     # normalizeEscalationPath(): deterministic auto-assignment of optional step/case IDs
    ├── validate.ts      # structural, semantic & static path validator (Intl timezone check + assertNever)
    ├── conditions.ts    # condition evaluator (injectable now: Date + ScheduleResolver interface)
    ├── cursor.ts        # serializable frame-based execution cursor
    ├── interpreter.ts   # pure resumable step interpreter (switch + assertNever)
    ├── template.ts      # safe {{path}} message & title renderer
    ├── describe.ts      # describeEscalationPath(), explainRunTrace(), toGraph()
    ├── simulate.ts      # plain virtual-clock dry-run simulator
    └── __tests__/
        ├── time.test.ts
        ├── normalize.test.ts
        ├── validate.test.ts
        ├── conditions.test.ts
        ├── interpreter.test.ts
        ├── template.test.ts
        ├── describe.test.ts
        └── simulate.test.ts
```

### Core Types (`src/schema.ts`)

```ts
/**
 * Naming convention:
 * - Object keys and `field` / template paths use `camelCase`.
 * - Enum, `type`, and operator values use `snake_case`.
 */

export type NotificationTarget =
  | { type: "channel"; notificationId: number }
  | { type: "user"; userId: number; method?: "email" | "sms" | "slack_dm" } // v2 (kept in schema; non-blocking validation warning in v1)
  | { type: "schedule"; scheduleId: number; layer?: "primary" | "secondary" | "all" }; // v2 (kept in schema; non-blocking validation warning in v1)

/**
 * Human-scale duration string matching `/^(\d+[smhd])+$/` summing to `1..604800`
 * seconds (`"1s"` to `"7d"`), e.g., `"30s"`, `"5m"`, `"10m"`, `"1h30m"`, `"3d"`.
 * Parsed internally to integer seconds via `parseDurationSeconds()` in `src/time.ts`,
 * which checks `Number.isSafeInteger` and short-circuits once the running total exceeds
 * `604800` per token so huge inputs (e.g., `"99999999999999999999d"`) fail cleanly.
 */
export type DurationString = string;

export type Weekday = "mon" | "tue" | "wed" | "thu" | "fri" | "sat" | "sun";

export type WorkingHoursWindow = {
  days: Weekday[];
  start: string; // "HH:MM" (24h)
  end: string; // "HH:MM" (24h); start > end means overnight window
};

export type WorkingHoursDefinition = {
  /** Optional when the root `EscalationPathDefinition.timezone` default is set. */
  timezone?: string; // IANA, validated via Intl.DateTimeFormat
  windows: WorkingHoursWindow[];
};

/** Either a named key from root `definition.workingHours` or an inline definition. */
export type WorkingHoursRef = string | WorkingHoursDefinition;

export type Primitive = string | number | boolean | null;

/** Slug format enforced on all explicit step and case `id` fields: `/^[a-z0-9][a-z0-9_-]{0,63}$/`. */
export type NodeId = string;

export type FieldOp =
  | "exists"
  | "not_exists"
  | "in"
  | "not_in"
  | "gt"
  | "gte"
  | "lt"
  | "lte"
  | "eq"
  | "not_eq"
  | "contains"
  | "not_contains"
  | "starts_with"
  | "ends_with";

export type Condition =
  | { type: "all"; conditions: Condition[] }
  | { type: "any"; conditions: Condition[] }
  | { type: "not"; condition: Condition }
  | { type: "working_hours"; workingHours: WorkingHoursRef }
  | {
      type: "field";
      /**
       * Dot-path into the unified evaluation root:
       * `{ title, summary, severity, elapsedSeconds, attributes, trigger: { title, summary, severity, attributes }, loop }`
       * Top-level `severity` and `attributes.*` reflect current effective state
       * (trigger values overlaid with live updates); `trigger.*` reads the
       * original immutable snapshot; `loop` is `{ iteration, maxIterations }` (1-based)
       * inside a `repeat` frame, or `null` outside.
       * Under `attributes.*` / `trigger.attributes.*`, flat dotted keys (e.g.,
       * `attributes.k8s.cluster.name`) are matched before falling back to nested traversal.
       */
      path: string;
      /**
       * Note: `severity` is a string (`"critical" | "major" | "minor" | "info"`), so use
       * `in` / `eq` rather than numeric `gt` / `gte` / `lt` / `lte`.
       * Missing fields (`undefined`) evaluate to `false` for all operators except
       * `not_exists` — notably `not_eq` / `not_in` / `not_contains` return `false` when
       * missing, unlike `not(eq)` which returns `true`.
       */
      op: FieldOp;
      value?: Primitive | Primitive[];
      caseInsensitive?: boolean;
    }
  | {
      type: "schedule"; // v2 (kept in schema/example; stubbed to always false + non-blocking warning in v1)
      scheduleId: number;
      predicate: "has_oncall" | "no_oncall" | "has_override";
    };

export type BranchCase = {
  /** Optional on input; auto-assigned as `${stepId}-case-${index}` by `normalizeEscalationPath()`. */
  id?: string;
  label?: string;
  when: Condition;
  then: EscalationStep[];
};

export type EscalationStep =
  | {
      id?: string; // optional on input; auto-assigned deterministically by `normalizeEscalationPath()`
      type: "notify";
      label?: string;
      targets: NotificationTarget[];
      urgency: "high" | "low";
      title?: string; // optional override; supports safe {{path}} interpolation, defaults to trigger.title
      message?: string; // supports safe {{path}} interpolation
    }
  | {
      id?: string;
      type: "wait";
      label?: string;
      duration: DurationString; // "1s".."7d" (1..604800 seconds)
    }
  | {
      id?: string;
      type: "wait_until";
      label?: string;
      workingHours: WorkingHoursRef;
      /** Maximum hold duration ("1s".."7d", default "7d"). When expired, execution continues to the next step even if still outside working hours. */
      maxWait?: DurationString;
    }
  | {
      id?: string;
      type: "branch";
      label?: string;
      cases: BranchCase[];
      else?: EscalationStep[];
    }
  | {
      id?: string;
      type: "repeat";
      label?: string;
      maxIterations: number; // 1..20
      /** Pre-check evaluated before iteration 1 and before each subsequent iteration (in the enclosing `loop` context). */
      stopWhen?: Condition;
      steps: EscalationStep[]; // non-empty (.min(1))
    }
  | {
      id?: string;
      type: "end"; // optional early termination; falling off root `steps` completes automatically
      label?: string;
      reason?: string;
    };

/** After `normalizeEscalationPath()`, every step and branch case is guaranteed to have a unique `id`. */
export type NormalizedEscalationPathDefinition = EscalationPathDefinition & {
  steps: NormalizedEscalationStep[];
};

export type EscalationPathDefinition = {
  schemaVersion: 1;
  /** Default IANA timezone inherited by `workingHours` entries, `working_hours` conditions, and `wait_until` steps that omit their own. */
  timezone?: string;
  /** Optional named working-hours definitions referenced by key via `workingHours: "<name>"` (keys match `/^[a-z0-9][a-z0-9_-]{0,63}$/`). */
  workingHours?: Record<string, WorkingHoursDefinition>;
  steps: EscalationStep[];
};

export type TriggerContext = {
  title: string;
  summary?: string | null;
  severity: string;
  attributes: Record<string, unknown>;
  triggeredAt: string; // ISO-8601
};

export type LiveRunState = {
  severity: string;
  liveAttributes: Record<string, unknown>;
};

export type LoopContext = {
  iteration: number; // 1-based
  maxIterations: number;
};

export type EvaluationContext = {
  trigger: TriggerContext;
  liveState: LiveRunState;
  /** Run start timestamp (ISO-8601, i.e., `escalation_run.createdAt`); `elapsedSeconds` is computed from `now - runStartedAt`. */
  runStartedAt: string;
  now: Date;
};

/**
 * Schema construction notes for clean `z.toJSONSchema()` output:
 * - Both `EscalationStep` and `Condition` use native `z.discriminatedUnion("type", [...])`
 *   with single `z.object(...)` variants (no `z.intersection` unions onto discriminated
 *   variants, preventing `allOf` / `not: {}` bloat in JSON Schema).
 * - `workingHours` is a single `z.union([z.string(), workingHoursDefinitionSchema])`
 *   emitting a clean `anyOf: [string, object]` XOR constraint.
 * - `field` operator/value compatibility is enforced via `.superRefine(...)` and
 *   `validateEscalationPath()` rather than intersecting a `FieldPredicate` union.
 * - Every Zod field and variant carries concise `.describe(...)` strings documenting
 *   non-obvious semantics (missing fields evaluate to `false` on `not_eq`/`not_in`/`not_contains`,
 *   distinct from `not(...)` which evaluates to `true`; `severity` is a string scale;
 *   `stopWhen` is a pre-check before iteration 1; `repeat` requires a fixed `wait`;
 *   `wait_until.maxWait` continues to the next step on expiry even if still outside windows;
 *   duration string format & bounds; `schedule` conditions and `user`/`schedule` targets
 *   are stubbed/deferred in v1 and emit non-blocking warnings).
 * - Recursive `z.lazy` schemas carry `.meta({ id: "EscalationStep" })` and
 *   `.meta({ id: "Condition" })` so Zod 4's `z.toJSONSchema()` emits clean `$defs`
 *   names instead of opaque `__schema0` identifiers.
 */
export const escalationPathJsonSchema = z.toJSONSchema(
  escalationPathDefinitionSchema,
);
```

### ID Normalization (`src/normalize.ts`)

`normalizeEscalationPath(def)` returns a `NormalizedEscalationPathDefinition` using a **two-pass** walk without mutating caller-supplied IDs (idempotent: `normalize(normalize(x))` equals `normalize(x)`):

- **Pass 1**: collects every explicit step `id` and case `id` across the entire definition into `usedIds`.
- **Pass 2**: preserves every explicit ID verbatim and fills omitted IDs deterministically while skipping `usedIds` (so an earlier omitted-ID `wait` never steals `"wait-1"` from a later explicit `id: "wait-1"`). Slugifies `step.label` (when present) or falls back to `${step.type}-${n}`, appending `-2`, `-3`, … on collision while keeping IDs within `/^[a-z0-9][a-z0-9_-]{0,63}$/`.
- Assigns missing `branch.cases[i].id` values as `${stepId}-case-${i}` (skipping `usedIds` / deduplicating if needed).
- Called by `createEscalationPath`, `updateEscalationPath`, `dryRunEscalationPath`, and internally by `describeEscalationPath`, `toGraph`, and `simulateEscalationPath` so stored definitions, rendered outlines, and traces always carry stable, unique IDs.

### Static Validation (`src/validate.ts`)

`validateEscalationPath(def)` returns `{ valid: boolean; errors: Issue[]; warnings: Issue[] }` where each `Issue` carries `{ code, message, nodeId?, path? }`:

- All explicit step and case `id`s (and all IDs after `normalizeEscalationPath`) match `/^[a-z0-9][a-z0-9_-]{0,63}$/` and are unique across the entire definition.
- Max nesting depth: `6`.
- Max total nodes: `100`.
- `wait.duration`: strict duration string matching `/^(\d+[smhd])+$/` whose parsed sum (`parseDurationSeconds`, with `Number.isSafeInteger` check and per-token early exit above `604800`) is in `1..604800` (`"1s"` to `"7d"`).
- `wait_until.maxWait`: optional strict duration string in `1..604800` (defaults to `"7d"`).
- `repeat.maxIterations`: integer in `1..20`; `repeat.steps` must be non-empty (`.min(1)` — blocking error, not a warning).
- **Static zero-wait loop guard**: every `repeat` body must guarantee at least one fixed `wait` on every non-`end` execution path, preventing hot CPU/outbox spin loops before a path can be saved:
  1. `branch`: every case's `then` **and** `else` must guarantee a `wait` or terminate with `end`. A `branch` with omitted/empty `else` has an implicit fall-through path that guarantees **no** `wait`.
  2. Nested `repeat`: a nested `repeat` **with** a `stopWhen` condition can execute 0 iterations (since `stopWhen` runs before iteration 1) and therefore does **not** guarantee a `wait` for the enclosing `repeat`. A nested `repeat` without `stopWhen` does (since `maxIterations >= 1` and its own body guarantees a `wait`).
  3. `wait_until`: can be a 0-second no-op when already inside a matching window and therefore does **not** satisfy the guaranteed-wait requirement; only fixed `wait` does.
- Valid `workingHours` & references: keys in `definition.workingHours` match `/^[a-z0-9][a-z0-9_-]{0,63}$/`; every entry has non-empty `windows` and a resolvable IANA timezone (`entry.timezone ?? definition.timezone`). On `working_hours` conditions and `wait_until` steps, `workingHours` is either a `string` (which must exist as an own property via `Object.hasOwn(definition.workingHours, key)` — never matching prototype keys like `"toString"` or `"constructor"`) or an inline `{ timezone?, windows }` object.
- Valid IANA timezone check via `Intl.DateTimeFormat` (`src/time.ts`) for root `definition.timezone` (when set), every `definition.workingHours` entry, and every inline `workingHours` object. An entry or inline object without its own `timezone` fails validation unless root `definition.timezone` is defined.
- **Static path validation** for both `field.path` and `{{path}}` template placeholders:
  - Reject unknown root segments with an actionable error listing valid roots (`title`, `summary`, `severity`, `elapsedSeconds`, `attributes`, `trigger`, `loop`) and suggesting `attributes.<key>` when appropriate.
  - Reject `loop.*` outside a `repeat` body (and inside `repeat.stopWhen` unless nested inside an outer `repeat`).
  - Reject numeric operators (`gt`/`gte`/`lt`/`lte`) on `severity` or `trigger.severity` with an actionable error suggesting `op: "in"` (e.g., `["critical", "major"]`).
  - Emit a non-blocking warning when comparing `severity` or `trigger.severity` against a literal outside `"critical" | "major" | "minor" | "info"`.
- AST traversal uses TypeScript `switch` + `assertNever` exhaustiveness checks across `EscalationStep` and `Condition` unions so adding a new node or condition kind is a compile error at every unhandled site.
- Non-empty `windows` array on `workingHours` definitions; each window must have non-empty `days`, strict `HH:MM` 24-hour `start`/`end` (`00:00`–`23:59`), and `start !== end`.
- Operator/value compatibility enforced by `.superRefine(...)` and `validateEscalationPath` (`exists`/`not_exists` forbid `value`; `in`/`not_in` require an array; `gt`/`gte`/`lt`/`lte` require a number; `eq`/`not_eq` require a primitive; `contains`/`not_contains` require `string | number | boolean`; `starts_with`/`ends_with` require `string`; `caseInsensitive` allowed only on `eq`, `not_eq`, `in`, `not_in`, `contains`, `not_contains`, `starts_with`, `ends_with`).
- Non-empty `targets` on `notify`; non-empty `cases` on `branch`; non-empty `steps` on `repeat`.
- Warnings (non-blocking): unreachable steps after an unconditional `end`; `user`/`schedule` notification targets and `schedule` conditions flagged as stubbed/deferred until v2 ships; `severity` literals outside `"critical" | "major" | "minor" | "info"`.

### Condition Evaluator (`src/conditions.ts`)

`evaluateCondition(condition, evalCtx, ports, opts)` returns `Promise<{ matched: boolean; summary: string }>`:

- **Combinators**: `all`, `any`, `not` (short-circuiting with structured summary).
- **`working_hours`**:
  - Resolves `wh = typeof condition.workingHours === "string" ? (definition.workingHours && Object.hasOwn(definition.workingHours, condition.workingHours) ? definition.workingHours[condition.workingHours] : undefined) : condition.workingHours` and uses `wh.timezone ?? definition.timezone` (already guaranteed present by validation).
  - Converts `evalCtx.now` to local `{ weekdayIndex, hours, minutes }` via `Intl.DateTimeFormat.formatToParts` (`src/time.ts`).
  - Matches if **any** window in `wh.windows` matches:
    - Normal window (`start < end`): `days.includes(weekday) && mins >= startMins && mins < endMins`.
    - Overnight window (`start > end`, e.g., `22:00`–`06:00`): `(days.includes(weekday) && mins >= startMins) || (days.includes(prevWeekday) && mins < endMins)`, where `prevWeekday` is computed via cyclic local weekday index `(weekdayIndex + 6) % 7` — never `nowMs - 86_400_000` (which breaks on 23-hour DST spring-forward days).
    - Equal (`start === end`): rejected by validator (ambiguous 0h vs 24h).
- **`field`**: resolves `path` via the shared safe resolver (`src/path.ts`) against the **never-spread** evaluation root:
  ```ts
  {
    title: trigger.title,
    summary: trigger.summary ?? null,
    severity: liveState.severity,
    elapsedSeconds: Math.max(
      0,
      Math.floor((evalCtx.now.getTime() - Date.parse(evalCtx.runStartedAt)) / 1000),
    ),
    attributes: { ...trigger.attributes, ...liveState.liveAttributes },
    trigger: {
      title: trigger.title,
      summary: trigger.summary ?? null,
      severity: trigger.severity,
      attributes: trigger.attributes,
    },
    loop: opts.loop ?? null, // { iteration, maxIterations } (1-based) inside `repeat`, else null
  }
  ```
  - **Dotted-key resolution (`src/path.ts`, shared with `template.ts`)**: explicitly blocks `__proto__`, `constructor`, and `prototype` at every segment. When the path starts with `attributes.` or `trigger.attributes.`, check exact flat key match via `Object.hasOwn(attrs, suffix)` first (so K8s/OTel/Prometheus/Sentry labels like `k8s.cluster.name`, `service.name`, and `app.kubernetes.io/name` resolve cleanly); otherwise fall back to nested dot traversal using `Object.hasOwn` at each hop.
  - **Missing-field (`undefined`) semantics**: `exists` → `false`, `not_exists` → `true`; all other operators (`eq`, `not_eq`, `in`, `not_in`, `contains`, `not_contains`, `starts_with`, `ends_with`, `gt`, `gte`, `lt`, `lte`) evaluate to `false` on `undefined` so missing labels never unexpectedly match negative branches like `attributes.env not_eq "staging"`. Note that this intentionally differs from `{ type: "not", condition: { type: "field", path: "attributes.env", op: "eq", value: "staging" } }`, which evaluates to `true` when `attributes.env` is missing.
  - **`contains` / `not_contains` & string operators**:
    - `contains` / `not_contains`: on `string` values, substring match when predicate `value` is a `string` (respecting `caseInsensitive`); on `Array` values, element membership (respecting `caseInsensitive` when comparing strings); on all other types, `false`.
    - `starts_with` / `ends_with`: `string` values only (respecting `caseInsensitive`); `false` otherwise.
    - `eq` / `not_eq` / `in` / `not_in`: when `caseInsensitive: true` and both sides are strings, compare lowercased; otherwise strict equality.
    - (Acknowledging always stops the run immediately via the state machine, so there is no `acknowledged` or `status` field.)
- **`schedule`**: delegates to a plain TypeScript `ScheduleResolver` interface:
  ```ts
  export type ScheduleResolution = {
    onCallUserIds: number[];
    hasOverride: boolean;
  };

  export interface ScheduleResolver {
    resolveSchedule(scheduleId: number, at: Date): Promise<ScheduleResolution>;
  }

  export const stubScheduleResolver: ScheduleResolver = {
    async resolveSchedule() {
      return { onCallUserIds: [], hasOverride: false };
    },
  };
  ```
  - `has_oncall` → `onCallUserIds.length > 0`
  - `no_oncall` → `onCallUserIds.length === 0`
  - `has_override` → `hasOverride === true`
  - In v1 `apps/workflows` passes `stubScheduleResolver` (emits a clear summary noting schedule resolution is not yet configured); in Phase C it swaps in the DB-backed resolver in one line.

### Failure Model & Typed Errors (`src/errors.ts`)

`advanceRun` uses a **single, unambiguous failure channel**:

- **Structural & safety failures** (`maxTransitionsPerTick` exceeded, corrupted cursor / missing `ownerStepId`): returned as `{ outcome: "failed", error, nextState, intents, trace }` so every `TraceEntry` accumulated earlier in that tick is preserved and committed atomically.
- **External port failures** (`ScheduleResolutionError`, a plain `Error` subclass carrying `scheduleId: number` and `cause: unknown`): **thrown** so `@openstatus/outbox` retries the step with backoff.

```ts
export class ScheduleResolutionError extends Error {
  readonly name = "ScheduleResolutionError";
  constructor(
    readonly scheduleId: number,
    readonly cause: unknown,
  ) {
    super(`Failed to resolve schedule #${scheduleId}`);
  }
}

export const advanceRun = (
  definition: NormalizedEscalationPathDefinition,
  state: ExecutionState,
  evalCtx: EvaluationContext,
  ports?: { scheduleResolver?: ScheduleResolver },
  opts?: { maxTransitionsPerTick?: number },
): Promise<AdvanceResult> => ...;
```

### Resumable Cursor & Pure Interpreter (`src/cursor.ts`, `src/interpreter.ts`)

```ts
export type ExecutionFrame =
  | { kind: "root"; nextIndex: number }
  | {
      kind: "branch";
      ownerStepId: string;
      branch: { kind: "matched"; caseId: string } | { kind: "else" };
      nextIndex: number;
    }
  | { kind: "repeat"; ownerStepId: string; iteration: number; nextIndex: number };

/** `escalation_run.step_seq` is the single source of truth for step sequence / CAS. */
export type ExecutionState = {
  frames: ExecutionFrame[];
  totalStepsExecuted: number;
};

export type NotifyIntent = {
  nodeId: string;
  stepLabel?: string;
  targets: NotificationTarget[];
  urgency: "high" | "low";
  renderedTitle: string;
  renderedMessage: string;
};

export type TraceEntry = {
  nodeId: string | null;
  type:
    | "condition_evaluated"
    | "loop_iteration"
    | "notify_queued"
    | "waiting"
    | "completed"
    | "failed";
  summary: string;
  metadata?: Record<string, unknown>;
};

export type AdvanceResult =
  | {
      outcome: "waiting";
      waitNodeId: string;
      waitSeconds: number;
      nextState: ExecutionState;
      intents: NotifyIntent[];
      trace: TraceEntry[];
    }
  | {
      outcome: "completed";
      reason: string;
      nextState: ExecutionState;
      intents: NotifyIntent[];
      trace: TraceEntry[];
    }
  | {
      outcome: "failed";
      error: string;
      nextState: ExecutionState;
      intents: NotifyIntent[];
      trace: TraceEntry[];
    };
```

Execution rules for `advanceRun(definition, state, evalCtx, ports, opts)`:

1. Pure and I/O-free: never sends notifications or writes DB rows directly. Expects a `NormalizedEscalationPathDefinition` (unique `id` on every step and case; callers passing unnormalized input run `normalizeEscalationPath()` first). Returns `NotifyIntent[]` and `TraceEntry[]` so the caller commits state, trace, deliveries, and the next wait job in one transaction. Builds a `Map<string, EscalationStep>` index once per call so looking up a frame's `ownerStepId` is O(1) and a missing ID returns `{ outcome: "failed", error, nextState, intents, trace }` (preserving prior trace entries).
2. Starts from `createInitialState()` (`{ frames: [{ kind: "root", nextIndex: 0 }], totalStepsExecuted: 0 }`).
3. Derives `loop: LoopContext | null` from the innermost active `repeat` frame (`{ iteration: frame.iteration + 1, maxIterations: step.maxIterations }`, 1-based) and passes it to both condition evaluation and message/title templating.
4. Pops exhausted frames and continues the parent frame. For a `repeat` frame whose body ends:
   - Increments `iteration` and resets `nextIndex = 0`.
   - If `iteration >= step.maxIterations`, pops the frame.
   - Otherwise re-evaluates `step.stopWhen` (if present) **in the enclosing `loop` context** (consistent with entry check in Rule 6; `maxIterations` already governs iteration count); if matched, pops the frame; else logs `loop_iteration` (iteration `iteration + 1` of `maxIterations`) and continues.
5. For `branch`: evaluates `step.cases` in order via `case.when`, **advances the current (parent) frame's `nextIndex` first**, then pushes `{ kind: "branch", ownerStepId: step.id, branch: { kind: "matched", caseId }, nextIndex: 0 }` (or `branch: { kind: "else" }` if `step.else?.length`).
6. For entering `repeat`: **advances the current (parent) frame's `nextIndex` first**; evaluates `step.stopWhen` (if present) **in the enclosing `loop` context** before iteration `0` — if matched, logs `condition_evaluated` and skips pushing; otherwise pushes `{ kind: "repeat", ownerStepId: step.id, iteration: 0, nextIndex: 0 }` and logs `loop_iteration` (iteration `1` of `maxIterations`).
7. For `notify`: renders `title` (`step.title ?? trigger.title`) and `message` (`step.message ?? "[{{severity}}] {{title}}"`) via `template.ts`, appends `NotifyIntent` and `notify_queued` trace entry, advances `nextIndex`.
8. For `wait`: parses `waitSeconds = parseDurationSeconds(step.duration)`, advances `nextIndex` in the current frame, stops immediately, and returns `{ outcome: "waiting", waitNodeId, waitSeconds, nextState, intents, trace }`.
9. For `wait_until`: resolves `wh = typeof step.workingHours === "string" ? (definition.workingHours && Object.hasOwn(definition.workingHours, step.workingHours) ? definition.workingHours[step.workingHours] : undefined) : step.workingHours` and `tz = wh.timezone ?? definition.timezone` via `src/time.ts`. If `evalCtx.now` is already inside one of `wh.windows`, logs a `condition_evaluated` trace entry noting it is already in-window, advances `nextIndex`, and continues in the same tick. Otherwise parses `maxWaitSeconds = parseDurationSeconds(step.maxWait ?? "7d")` and computes `waitSeconds = Math.max(1, Math.min(Math.ceil((nextWindowStartMs - nowMs) / 1000), maxWaitSeconds))` (ceiling so sub-second truncation never wakes 1 s early before a following `working_hours` check), advances `nextIndex`, and returns `{ outcome: "waiting", waitNodeId: step.id, waitSeconds, nextState, intents, trace }`. When `maxWait` expires, execution **continues** to the next step even if still outside working hours. In `src/time.ts`, a spring-forward nonexistent window start shifts forward to the first valid instant after the gap, a fall-back ambiguous start picks the first occurrence, and the resolved instant is guaranteed to satisfy `isInWindow(resolvedInstant) === true` when not capped by `maxWait`.
10. For `end`: clears `frames` and returns `{ outcome: "completed", reason, ... }`.
11. When `frames` empties naturally: returns `{ outcome: "completed", reason: "Escalation path exhausted", ... }`.
12. Safety guard: if `transitions >= maxTransitionsPerTick` (default `100`), returns `{ outcome: "failed", error: "Exceeded max transitions per tick", nextState, intents, trace }`.

### Safe Templating (`src/template.ts`)

- `renderTemplate(template, root)` replaces `{{path}}` placeholders using the same shared path resolver (`src/path.ts`, including prototype-pollution guards, flat dotted-key lookup under `attributes.*` / `trigger.attributes.*`, and `loop.iteration` / `loop.maxIterations`). No `eval`, no `Function`, no loops/helpers.
- Non-primitive formatting (never outputs `"[object Object]"`):
  - `null` / `undefined` → `""`
  - `string` / `number` / `boolean` → `String(value)`
  - Array of primitives → joined with `", "`
  - Objects / nested arrays → `JSON.stringify(value)`
- Renders both `title` (default `trigger.title`) and `message` (default `"[{{severity}}] {{title}}"`).

### Human- & Agent-Readable Descriptions & Timeline (`src/describe.ts`)

- `describeEscalationPath(def, labels?)`: accepts a raw `EscalationPathDefinition` (calls `normalizeEscalationPath()` internally so `node.id` is never `undefined`) and renders the deterministic Markdown outline shown above, displaying duration strings alongside raw seconds (e.g., `Wait 5m (300s)`, `max 3d / 259,200s, then continues`). Renders negative field operators unambiguously (e.g., `` `attributes.env` exists and != `"staging"` `` for `not_eq`, distinguishing from `not(eq)`), and marks `schedule` conditions / `user` / `schedule` targets as stubbed in v1. Accepts optional `{ channels?: Record<number, { name: string; provider: string }>; schedules?: Record<number, { name: string }> }` so agents and humans see `→ #ops-primary (slack, #101)` instead of opaque integer IDs.
- `explainRunTrace(events)`: renders `escalation_run_event[]` into a concise Markdown timeline explaining why each branch matched, what fired (and delivery outcomes), what waits elapsed, and why the run stopped.
- `toGraph(def)`: accepts a raw `EscalationPathDefinition` (normalizes internally) and returns the deterministic `{ nodes, edges }` projection for a future visual builder.

### Virtual-Clock Simulator (`src/simulate.ts`)

- `simulateEscalationPath(def, scenario)` accepts a raw `EscalationPathDefinition` (normalizes internally) and `{ trigger, startAt, acknowledgeAtSeconds?, resolveAtSeconds?, liveStateChanges?, scheduleResponses?, maxVirtualSeconds? }`.
- Runs a plain virtual-clock loop (`virtualNowMs` starting at `Date.parse(startAt)`, advancing by `waitSeconds * 1000` on each `waiting` outcome, passing `now: new Date(virtualNowMs)`, `runStartedAt: startAt`, and a mock `ScheduleResolver` into `advanceRun`). Applies scheduled `liveStateChanges` (mutating `severity` / `liveAttributes`) mid-run. When `acknowledgeAtSeconds` is reached, the simulated run halts immediately as `acknowledged` (and if `resolveAtSeconds` is also set, transitions `acknowledged → resolved` or `running → resolved`).
- Returns a complete timeline of notifications, waits, branch decisions, and final outcome — reusable for unit tests, dry-run service verb, CLI, future MCP agent verification, and dashboard preview.

### Dependency & Effect Boundary (ADR-0002)

- **`@openstatus/escalation` stays `zod`-only**: per `docs/adr/0002-use-effect-for-retry-policies.md`, Effect is scoped to retry/timeout policies and not used for DI layers, services, or pure evaluators. Keeping `@openstatus/escalation` free of `effect` keeps it small, browser-safe for the dashboard UI, and trivial to read and test.
- **`effect@4.1.7` lives at I/O boundaries in `apps/workflows`**: outbox handlers use `Effect.tryPromise` + `Effect.timeoutFail` strictly for notification delivery timeouts/error classification and external `ScheduleResolver` timeouts.
- **No `Effect.sleep`, `Fiber`, or `effect/workflow` for waits**: in-memory sleeps are lost on Fly.io deploys/restarts, and `effect/workflow` would duplicate `@openstatus/outbox`. Keep `@openstatus/outbox` + Turso for all durable waits and timers.
- **No `Effect.Schema` replacing Zod 4**: `@openstatus/outbox` `defineKind`, `drizzle-zod`, `packages/services`, and MCP tools all standardize on Zod 4 + `z.toJSONSchema()`.
- **No `Effect` return types in `packages/services/src/escalation`**: public service verbs remain `async` / `Promise<T>` over Drizzle's `withTransaction(ctx, ...)`.
- **No `Effect.forEach` fan-out replacing per-target delivery rows**: keeping one `escalation.delivery` row per target gives independent retry, independent dead-lettering, SMS quota checks, and atomic cancellation on ack.

---

## Phase 2 — Database Schema & Migration (`packages/db`)

### New Schema Module: `packages/db/src/schema/escalations/`

Export from `packages/db/src/schema/index.ts`, add `"./src/schema/escalations": "./src/schema/escalations/index.ts"` to `packages/db/package.json`, and add `"@openstatus/escalation": "workspace:*"` to `packages/db/package.json` (no dependency cycle since `@openstatus/escalation` depends only on `zod`, matching the existing `@openstatus/assertions` pattern).

All three tables use `integer("id").primaryKey({ autoIncrement: true })` so audit rows and outbox keys never collide with reused rowids.

1. **`escalation_path`**
   - `id`: `integer("id").primaryKey({ autoIncrement: true })`
   - `workspaceId`: `integer("workspace_id").notNull().references(() => workspace.id, { onDelete: "cascade" })`
   - `name`: `text("name", { length: 256 }).notNull()`
   - `slug`: `text("slug", { length: 128 }).notNull()`
   - `description`: `text("description")`
   - `enabled`: `integer("enabled", { mode: "boolean" }).notNull().default(true)`
   - `definition`: `text("definition", { mode: "json" }).$type<NormalizedEscalationPathDefinition>().notNull()`
   - `version`: `integer("version").notNull().default(1)` (incremented whenever `definition` changes)
   - `createdBy`: `integer("created_by").references(() => user.id, { onDelete: "set null" })`
   - `updatedBy`: `integer("updated_by").references(() => user.id, { onDelete: "set null" })`
   - `createdAt`, `updatedAt`: timestamp defaults `sql\`(strftime('%s', 'now'))\``
   - `deletedAt`: nullable timestamp (soft-delete so in-flight runs and audit history keep referencing the path)
   - Indexes: unique partial index `escalation_path_workspace_slug_idx` on `(workspaceId, slug)` where `deletedAt IS NULL`; index on `(workspaceId)` where `deletedAt IS NULL`.

2. **`escalation_run`**
   - `id`: `integer("id").primaryKey({ autoIncrement: true })`
   - `workspaceId`: `integer("workspace_id").notNull().references(() => workspace.id, { onDelete: "cascade" })`
   - `pathId`: `integer("path_id").notNull().references(() => escalationPath.id, { onDelete: "cascade" })` (matches `packages/db/src/schema/webhooks/webhook.ts` so hard workspace deletion never hits an FK constraint; normal path deletion remains soft-delete via `deletedAt`)
   - `pathVersion`: `integer("path_version").notNull()`
   - `definitionSnapshot`: `text("definition_snapshot", { mode: "json" }).$type<NormalizedEscalationPathDefinition>().notNull()` (isolates in-flight runs from later edits)
   - `idempotencyKey`: `text("idempotency_key")` (exact request deduplication, unique per workspace forever)
   - `title`: `text("title", { length: 512 }).notNull()`
   - `summary`: `text("summary")`
   - `severity`: `text("severity", { length: 64 }).notNull()`
   - `triggerPayload`: `text("trigger_payload", { mode: "json" }).$type<Record<string, unknown>>().notNull()`
   - `liveAttributes`: `text("live_attributes", { mode: "json" }).$type<Record<string, unknown>>().notNull()`
   - `status`: `text("status", { enum: ["running", "acknowledged", "resolved", "canceled", "completed", "failed"] }).notNull().default("running")`
   - `state`: `text("state", { mode: "json" }).$type<ExecutionState>().notNull()`
   - `stepSeq`: `integer("step_seq").notNull().default(0)` (optimistic CAS token)
   - `nextStepAt`: `integer("next_step_at", { mode: "timestamp" })`
   - `acknowledgedAt`, `resolvedAt`, `canceledAt`, `completedAt`: nullable timestamps
   - `acknowledgedBy`, `resolvedBy`, `canceledBy`: nullable FK `user.id` (`onDelete: "set null"`)
   - `lastError`: `text("last_error")`
   - `createdAt`, `updatedAt`: timestamp defaults
   - Indexes:
     - unique partial index `escalation_run_workspace_idempotency_idx` on `(workspaceId, idempotencyKey)` where `idempotencyKey IS NOT NULL`
     - index `escalation_run_workspace_status_idx` on `(workspaceId, status, createdAt)`
     - index `escalation_run_path_id_idx` on `(pathId)`

   **Run state machine**:

   ```text
   running       → acknowledged | resolved | canceled | completed | failed
   acknowledged  → resolved | canceled
   terminal      → resolved, canceled, completed, failed
   ```

   Acknowledging immediately cancels all pending outbox rows (wait timers & unsent deliveries) while keeping the run eligible to transition to `resolved` or `canceled` (preserving MTTA/MTTR and letting `alert_action` resolve it when the originating alert resolves).

3. **`escalation_run_event`**
   - `id`: `integer("id").primaryKey({ autoIncrement: true })`
   - `runId`: `integer("run_id").notNull().references(() => escalationRun.id, { onDelete: "cascade" })`
   - `workspaceId`: `integer("workspace_id").notNull().references(() => workspace.id, { onDelete: "cascade" })`
   - `stepSeq`: `integer("step_seq")` (nullable — set for step-produced events, null for out-of-band lifecycle updates; total chronological ordering uses `AUTOINCREMENT id`)
   - `nodeId`: `text("node_id")`
   - `type`: `text("type", { enum: ["triggered", "condition_evaluated", "loop_iteration", "notify_queued", "delivery_succeeded", "delivery_failed", "delivery_skipped", "waiting", "acknowledged", "resolved", "canceled", "live_state_updated", "completed", "failed"] }).notNull()`
   - `summary`: `text("summary").notNull()`
   - `metadata`: `text("metadata", { mode: "json" }).$type<Record<string, unknown>>()`
   - `createdAt`: timestamp default
   - Index: `escalation_run_event_run_id_id_idx` on `(runId, id)`.

### Audit Action Catalog (`packages/db/src/schema/audit_logs/validation.ts`)

Add variants following the existing `action(...)` helper convention:

```ts
const escalationPathActions = [
  action("escalation_path.create", "escalation_path", intId),
  action("escalation_path.update", "escalation_path", intId),
  action("escalation_path.delete", "escalation_path", intId),
] as const;

const escalationRunActions = [
  action("escalation_run.create", "escalation_run", intId, {
    optionalMetadata: true,
  }),
  action("escalation_run.update", "escalation_run", intId, {
    optionalMetadata: true,
  }),
] as const;
```

### Migration

Generate a **single** migration file with:

```sh
pnpm --filter @openstatus/db generate
```

---

## Phase 3 — Services Layer & Outbox Kinds (`packages/services/src/escalation`)

Add `./escalation` and `./escalation/kinds` exports to `packages/services/package.json`. Add `@openstatus/escalation: workspace:*` to `packages/services/package.json`.

### Outbox Kinds (`src/escalation/kinds.ts`, Edge-safe)

```ts
export const escalationStep = defineKind({
  kind: "escalation.step",
  lane: "escalations",
  payload: z.object({
    runId: z.number().int(),
    expectedStepSeq: z.number().int().nonnegative(),
  }),
  deadlineSeconds: 600,
  retentionDays: 30,
});

export const escalationDelivery = defineKind({
  kind: "escalation.delivery",
  lane: "escalation_deliveries",
  payload: z.object({
    runId: z.number().int(),
    workspaceId: z.number().int(),
    stepSeq: z.number().int().nonnegative(),
    intentIndex: z.number().int().nonnegative(),
    nodeId: z.string(),
    targetIndex: z.number().int().nonnegative(),
    target: notificationTargetSchema,
    urgency: z.enum(["high", "low"]),
    title: z.string(),
    summary: z.string().nullable(),
    message: z.string(),
    severity: z.string(),
    pathName: z.string(),
    stepLabel: z.string().nullable(),
    triggeredAt: z.string(),
  }),
  deadlineSeconds: 300,
  retentionDays: 30,
});

export function escalationRunSubjectKey(runId: number): string {
  return `escalation_run:${runId}`;
}

export function escalationStepDedupKey(runId: number, stepSeq: number): string {
  return `escalation_step:${runId}:${stepSeq}`;
}

export function escalationDeliveryDedupKey(
  runId: number,
  stepSeq: number,
  intentIndex: number,
  targetIndex: number,
): string {
  return `escalation_delivery:${runId}:${stepSeq}:${intentIndex}:${targetIndex}`;
}
```

- `orderingKey` on `escalationStep` is `escalationRunSubjectKey(runId)` so steps for the same run never execute out of order across workers.
- `orderingKey` on `escalationDelivery` is `null` so fan-out across multiple targets in the same step runs concurrently.
- Both kinds share `subjectKey = escalation_run:${runId}`, so `cancel(tx, { subjectKey })` atomically cancels both pending wait timers and unsent deliveries when a run is acknowledged, resolved, or canceled.

### Workspace-Scoped Service Verbs

All verbs live in `packages/services/src/escalation/`, enforce `requireScope(ctx, "incidents:read" | "incidents:write")` and `requireFeature(ctx, "oncall")` at entry, and record `emitAudit` inside `withTransaction`. Because `withTransaction(ctx, ...)` honors an existing transaction passed on `ctx.db` via `isTx(db)`, future callers like the `ingest` worker can atomically write `alert` + `escalation_run` + `alert_action` + `outbox` in a single transaction under the `alertSource` actor (`{ type: "alertSource"; sourceId; userId? }`) with full audit attribution.

| Verb | Scope | Audit | Behaviour |
| --- | --- | --- | --- |
| `createEscalationPath` | `incidents:write` | `escalation_path.create` | Normalizes optional IDs via `normalizeEscalationPath`, validates AST via `validateEscalationPath`; checks all `channel` target `notificationId`s belong to `ctx.workspace.id`; inserts row (`version: 1`). |
| `updateEscalationPath` | `incidents:write` | `escalation_path.update` | Normalizes optional IDs via `normalizeEscalationPath`, validates updated AST & channel ownership; bumps `version` if `definition` changed. In-flight runs keep their `definitionSnapshot`. |
| `deleteEscalationPath` | `incidents:write` | `escalation_path.delete` | Soft-deletes (`deletedAt = now`). In-flight runs continue using their snapshot. |
| `getEscalationPath` | `incidents:read` | — | Fetches single non-deleted path in workspace + computed `describeEscalationPath(def, labels)` summary with resolved channel names & providers. |
| `listEscalationPaths` | `incidents:read` | — | Lists workspace paths (optional `enabled` filter). |
| `dryRunEscalationPath` | `incidents:read` | — | Pure virtual-clock run via `simulateEscalationPath` (accepts saved `pathId` or inline `definition`, normalized via `normalizeEscalationPath`). |
| `triggerEscalation` | `incidents:write` | `escalation_run.create` | Validates path exists in workspace & is enabled. Checks `(workspaceId, idempotencyKey)` → returns existing run with `{ deduped: true }`. Otherwise in one transaction: inserts `escalation_run`, inserts `triggered` event, enqueues `escalationStep(expectedStepSeq: 0, delaySeconds: 0)`. |
| `acknowledgeEscalationRun` | `incidents:write` | `escalation_run.update` | Conditional `UPDATE ... WHERE status = 'running'`; sets `acknowledgedAt/By`, records `acknowledged` event, calls `cancel(tx, { subjectKey })`. Does not auto-send follow-up notifications. Returns `ConflictError` if already acknowledged or terminal. |
| `resolveEscalationRun` | `incidents:write` | `escalation_run.update` | Conditional `UPDATE ... WHERE status IN ('running', 'acknowledged')`; sets `resolvedAt/By`, records `resolved` event, calls `cancel(tx, { subjectKey })` (no-op if already acknowledged). Does not auto-send follow-up notifications. |
| `cancelEscalationRun` | `incidents:write` | `escalation_run.update` | Conditional `UPDATE ... WHERE status IN ('running', 'acknowledged')`; sets `canceledAt/By`, records `canceled` event, calls `cancel(tx, { subjectKey })` (no-op if already acknowledged). |
| `updateEscalationRunLiveState` | `incidents:write` | `escalation_run.update` | Merges `liveAttributes` and/or updates `severity` on a `running` run; records `live_state_updated` event. |
| `getEscalationRun` | `incidents:read` | — | Fetches run in workspace. |
| `listEscalationRuns` | `incidents:read` | — | Filterable by `pathId`, `status`. |
| `listEscalationRunEvents` | `incidents:read` | — | Ordered timeline of events for a run. |

### Worker-Side Internal Helpers

Placed in `packages/services/src/escalation/runtime.ts` (annotated with `// oxlint-disable-next-line openstatus/services-mutation-guards -- worker/drainer bookkeeping with no actor to scope or audit`, matching `webhook/delivery.ts` and `notification/outbox.ts`):

- `loadEscalationRunForStep(runId)`: loads run row + path name.
- `commitEscalationStepTransition(args)`: executes in one DB transaction:
  1. Optimistic CAS update: `UPDATE escalation_run SET state = nextState, step_seq = expectedStepSeq + 1, next_step_at = ..., status = ..., completed_at = ..., last_error = ... WHERE id = runId AND status = 'running' AND step_seq = expectedStepSeq` (sets `next_step_at = null` when `outcome === "completed"` or `outcome === "failed"`). If 0 rows updated, returns `{ applied: false }` cleanly (no duplicate deliveries or timers).
  2. Inserts all accumulated trace events (`escalation_run_event`).
  3. **Only when `outcome === "waiting" || outcome === "completed"`**, enqueues one `escalationDelivery` row per target across `intents` (with deterministic `dedupKey`; `title` is set to `intent.renderedTitle` from `notify.title` override or default `run.title`). When `outcome === "failed"`, does **not** enqueue `intents` and calls `cancel(tx, { subjectKey })` to clear any stray pending rows.
  4. If `outcome === "waiting"`, enqueues next `escalationStep` with `expectedStepSeq: expectedStepSeq + 1` and `delaySeconds: waitSeconds`.
  5. Returns `{ applied: true, enqueuedDeliveries: number, scheduledNextStep: boolean }`.
- `loadEscalationDeliveryBatch(args)`: batch-loads runs and workspace notifications for the delivery handler (and reuses `loadSmsQuotaBlocked` from `packages/services/src/notification`).
- `recordEscalationDeliveryOutcome(args)`: inserts `delivery_succeeded` / `delivery_failed` / `delivery_skipped` event.
- `markEscalationRunFailed(args)`: called from `onDead` when an `escalation.step` exhausts retries/deadline; transitions `running → failed`, sets `lastError`, appends `failed` event, cancels remaining pending rows for that run.
- `failStaleEscalationRuns()`: safety-net sweep mirroring `failStaleDeliveries` in `packages/services/src/webhook/delivery.ts`. Requires a generous clock-skew buffer: finds `running` runs whose `nextStepAt` (or `createdAt` when `stepSeq === 0`) is older than `stepDeadlineSeconds + 120s` **AND** that have `NOT EXISTS` a pending `escalation.step` row in `outbox`. Marks them `failed`, appends a `failed` event, and cancels any stray outbox rows. Idempotent.

### Required Reference Doc Updates (`pnpm verify`)

- **`docs/SCOPES.md`**: add all new escalation read verbs to `incidents:read` and write verbs to `incidents:write`.
- **`docs/AUDIT_LOGS.md`**: add rows for `escalation_path` (`create`, `update`, `delete`) and `escalation_run` (`create`, `update`).
- **`docs/EVENTS.md`**: add `escalation_path` and `escalation_run` to "Audited entities without events" (with rationale: internal routing config & runtime state; webhook event family deferred until external integrations need it).

---

## Phase 4 — Trigger-Agnostic Notification Channel Delivery (`packages/notifications/*`)

### Shared Context (`packages/notifications/base/src/types.ts`)

Add alongside `NotificationContext` (leaving existing monitor alert methods untouched):

```ts
export interface EscalationNotificationContext {
  notification: Notification;
  runId: number;
  nodeId: string;
  pathName: string;
  stepLabel?: string | null;
  title: string;
  summary?: string | null;
  message: string;
  severity: string;
  urgency: "high" | "low";
  triggeredAt: string; // ISO-8601
}
```

### Provider Adoption

Export `sendEscalation(ctx: EscalationNotificationContext): Promise<void>` in all 13 provider packages under `packages/notifications/`:

- `discord`, `email`, `google-chat`, `grafana-oncall`, `ms-teams`, `ntfy`, `opsgenie`, `pagerduty`, `slack`, `twillio-sms`, `telegram`, `webhook`, `bird-whatsapp`

Each provider reuses its existing credential schema parser and HTTP/SDK transport (including `safeFetch`), formatting the escalation payload cleanly without requiring a `monitor` row. For external incident-router providers (`pagerduty`, `opsgenie`, `grafana-oncall`), pass `escalation_run:${runId}:${nodeId}` as the dedup/alias key so distinct escalation steps page cleanly while retries of the same step coalesce. For `email`, add an escalation email template in `@openstatus/emails`.

### Dispatch Map (`apps/workflows/src/outbox/handlers/escalation-channels.ts`)

```ts
export const escalationProviderToFunction: Record<
  NotificationProvider,
  (ctx: EscalationNotificationContext) => Promise<void>
> = { ... };
```

---

## Phase 5 — Workflows Runtime (`apps/workflows`)

### Outbox Lanes (`apps/workflows/src/outbox/index.ts`)

Extend `Lane` and `LANES`:

```ts
export type Lane =
  | "alerts"
  | "fanout"
  | "subscribers"
  | "hooks"
  | "webhooks"
  | "escalations"
  | "escalation_deliveries";

export const LANES = {
  // ...existing lanes...
  escalations: { batch: 20, concurrency: 5, pollMs: 5_000 },
  escalation_deliveries: { batch: 50, concurrency: 10, pollMs: 5_000 },
} satisfies Record<Lane, LaneConfig>;
```

Attach handlers in `initOutbox(db)`:

```ts
attachEscalationHandlers(instance);
```

### Handlers (`apps/workflows/src/outbox/handlers/`)

1. **`escalation-step.ts`** (`escalation.step` on lane `escalations`):
   - `load`: batch-loads runs via `loadEscalationRunForStep`.
   - `deliver`:
     - Skips cleanly if run is missing, no longer `running`, or `run.stepSeq !== payload.expectedStepSeq`.
     - Runs `advanceRun(run.definitionSnapshot, run.state, evalCtx, { scheduleResolver })` directly (where `evalCtx.runStartedAt` is `run.createdAt` and `evalCtx.now` is `new Date()`). In v1, `scheduleResolver` is `stubScheduleResolver`; in Phase C, the DB-backed resolver adapter in `apps/workflows` wraps I/O calls with `Effect.tryPromise` + `Effect.timeoutFail` per ADR-0002.
     - Structural/safety failures (`maxTransitionsPerTick`, corrupted cursor) return `{ outcome: "failed", ..., trace }` so `commitEscalationStepTransition` records the terminal `failed` status along with all accumulated trace entries; thrown `ScheduleResolutionError` propagates so `@openstatus/outbox` retries it.
     - Calls `commitEscalationStepTransition(...)`.
     - If `applied && enqueuedDeliveries > 0`, calls `outbox.wake("escalation_deliveries")` so notifications dispatch immediately instead of waiting for the 5 s poll.
   - `onDead`: calls `markEscalationRunFailed` and reports to Sentry.

2. **`escalation-delivery.ts`** (`escalation.delivery` on lane `escalation_deliveries`):
   - `load`: batch-loads runs, notifications, and SMS quota (`loadSmsQuotaBlocked`).
   - `deliver`:
     - If `run` is missing (e.g., workspace hard-deleted mid-flight) → return `{ status: "skipped", reason: "run-missing" }` directly **without** calling `recordEscalationDeliveryOutcome` (inserting into `escalation_run_event` would violate the FK to `escalation_run.id` and cause retry churn).
     - If `run` is in an explicit halt state (`acknowledged`, `resolved`, `canceled`, `failed`) → record `delivery_skipped` via `recordEscalationDeliveryOutcome` and return `{ status: "skipped", reason: "run-halted" }`. **Important**: allow delivery when `run.status === "running" || run.status === "completed"` so a final `notify` immediately before `end` (no trailing `wait`) is never dropped!
     - If `target.type !== "channel"` → record `delivery_skipped` and return `{ status: "skipped", reason: "target-type-not-supported-in-v1" }` (leaves clean extension point for `user` and `schedule` in Phase C).
     - **SQLite rowid-reuse check**: notification must exist AND `notification.workspaceId === row.workspaceId`. Otherwise record `delivery_skipped` and skip (`"notification-missing-or-wrong-workspace"`).
     - If `notification.provider === "sms"` and `smsBlocked.get(workspaceId) === true` → record `delivery_skipped` and skip (`"sms-quota-exceeded"`).
     - Wraps `escalationProviderToFunction[notification.provider](ctx)` with `Effect.tryPromise` + `Effect.timeoutFail` (bounded by `NOTIFICATION_TIMEOUT_MS`, compliant with ADR-0002), classifying failures into local `PermanentDeliveryError` (e.g., HTTP 404/410 deleted webhook or invalid recipient → return `{ status: "dead" }` immediately instead of wasting retries) vs `TransientDeliveryError` (5xx/network/timeout → throw so `@openstatus/outbox` handles backoff/retries). **Do not stack long `Effect.retry` loops inside the outbox handler**, which would race the outbox lease.
     - Transient throws retry via the outbox without writing noisy `delivery_failed` events; on success, record `delivery_succeeded` via `recordEscalationDeliveryOutcome`.
   - `onDead`: when `run` still exists, records `delivery_failed` event (once retries/deadline exhaust or a `PermanentDeliveryError` settles dead) and reports to Sentry.

### Stale-Run Recovery Cron (`apps/workflows/src/cron/escalation-stale.ts`)

Add `handleEscalationStaleRunsCron()` wired into `apps/workflows/src/cron/scheduler.ts`, mirroring `handleWebhookStaleDeliveriesCron` in `apps/workflows/src/cron/webhook-retention.ts`. It wraps `failStaleEscalationRuns()` in `withBusyRetry` and logs any orphaned `running` runs recovered after a machine crash or missed `onDead` hook.

### Boundary: No HTTP Routes in `apps/workflows`

`apps/workflows` exposes **no** `/escalation/*` HTTP routes in v1. It runs only outbox workers and the stale-run safety-net cron. Callers invoke `@openstatus/services/escalation` directly (writing the run and initial `escalation.step` row straight to Turso, which the `escalations` lane polls every 5 s); Phase D exposes ConnectRPC/MCP endpoints through `apps/server`.

---

## Phase 6 — Verification & Test Plan

### Test Matrix

| Layer | Files | Cases Covered |
| --- | --- | --- |
| Engine (`@openstatus/escalation`) | `packages/escalation/src/__tests__/*.test.ts` | Schema validation, unified `type` discriminator, `camelCase`/`snake_case` naming rules, duration string parsing (`"30s"`, `"5m"`, `"1h30m"`, `"3d"`, `"0s"` rejection, overflow strings like `"99999999999999999999d"` failing cleanly via `Number.isSafeInteger`/early exit) & `1..604800`s bounds, two-pass `normalizeEscalationPath` deterministic auto-assigned IDs (preserving explicit IDs, forward collision avoidance when an earlier omitted-ID `wait` precedes an explicit `wait-1`, and idempotency `normalize(normalize(x)) === normalize(x)`), ID slug regex, root `timezone` inheritance, single `workingHours: string \| WorkingHoursDefinition` field + missing ref + `Object.hasOwn` guard rejecting prototype keys (`"toString"`, `"constructor"`, `"__proto__"`), & `z.toJSONSchema()` snapshot (clean `$defs` names, no `allOf`/`not: {}` bloat, `.describe(...)` metadata, valid round-trip); duplicate IDs, depth/node limits, invalid timezones via `Intl.DateTimeFormat`, bad `HH:MM`, `start === end`, empty `windows`, `wait_until.maxWait` bounds & expiry continuation, empty `repeat.steps` blocking error, `.superRefine` operator/value rejections (`not_eq`, etc.), static path validation (unknown roots, `loop.*` outside `repeat` body / inside `stopWhen`, numeric ops on `severity` error, unknown `severity` literal warning), non-blocking warnings for `user`/`schedule` targets and `schedule` conditions, zero-wait loop detection (incl. `branch` without `else`, nested `repeat` with `stopWhen`, and `wait_until`-only loop bodies); all condition families with injected `now: Date` (`all`/`any`/`not`, multi-window & overnight `working_hours` with DST spring-forward/fall-back edges, `wait_until` already in-window immediate continue + `Math.ceil` sub-second boundary (never wakes 1 s early before a following `working_hours` check) + next-window calculation across weekday/weekend/overnight/DST (spring-forward nonexistent start shifts forward, fall-back fold picks first occurrence) + `maxWait` cap continuing past expiry, unified `field` effective-state + full immutable `trigger.*` (`trigger.title`, `trigger.severity`, `trigger.attributes.*`) + `loop.iteration`/`loop.maxIterations` + flat dotted-key lookup for `k8s.cluster.name` & `app.kubernetes.io/name` + prototype-pollution guards + missing-field `false` semantics on `not_eq`/`not_in`/`not_contains` vs `not(eq)` + `contains` on strings vs arrays + `starts_with`/`ends_with` + `caseInsensitive`, `elapsedSeconds` derived from `now - runStartedAt`, plain `ScheduleResolver` predicates); resumable cursor across `notify` (incl. `title` override), `wait`, `wait_until`, `branch` (`cases` / `when` / `then` / `else`, `caseId`, parent `nextIndex` advancement), `repeat` (entry `stopWhen` short-circuit before iter 1, mid-loop `stopWhen`, `maxIterations`, missing `ownerStepId` → `{ outcome: "failed", trace }`), `end`, `maxTransitionsPerTick` → `{ outcome: "failed", trace }` (preserving pre-failure trace), thrown `ScheduleResolutionError` on port failure; safe `{{path}}` templating (incl. `trigger.title`, dotted attribute keys, `loop.*`, array/object formatting without `[object Object]`); `describeEscalationPath` (with & without `labels`, duration strings, unambiguous `not_eq` wording, `maxWait` continuation note, `schedule` stub note), `explainRunTrace` & `toGraph` snapshots; `simulateEscalationPath` plain virtual-clock timelines (incl. immediate halt on `acknowledgeAtSeconds` + `resolveAtSeconds` and zero drift on `elapsedSeconds`). |
| Services (`@openstatus/services`) | `packages/services/src/escalation/__tests__/*.test.ts` | Scope checks (`incidents:read`, `incidents:write`, rejects other-group keys); audit rows verified via `readAuditLog`; cross-workspace notification rejection; `idempotencyKey` deduplication; `running → acknowledged → resolved` lifecycle preserving both `acknowledgedAt` and `resolvedAt`; snapshot isolation when editing/deleting a path mid-run; optimistic CAS rejects stale `expectedStepSeq`; multiple `notify` intents in one tick get distinct `intentIndex` dedup keys; atomic `cancel(tx, { subjectKey })` on ack/resolve/cancel; `failStaleEscalationRuns` respects grace buffer + `NOT EXISTS` guard and recovers orphaned `running` runs. |
| Notifications (`@openstatus/notifications/*`) | Unit tests per provider | `sendEscalation` payload formatting, credential parsing without a `monitor` object across all 13 providers, and `escalation_run:${runId}:${nodeId}` dedup keys on PagerDuty/Opsgenie/Grafana OnCall. |
| Workflows (`@openstatus/workflows`) | `apps/workflows/src/outbox/escalation.integration.test.ts` | End-to-end outbox flow with fake senders & `defineTestConfig({ database: true })`: trigger → immediate `notify` → `wait` scheduled with `delaySeconds` → branch taken on `working_hours` & unified `field` live updates → final `notify` immediately before `end` still delivers when `status === "completed"` → two `notify` steps in one tick both deliver → `ScheduleResolutionError` thrown from resolver retries via outbox while `{ outcome: "failed", trace }` commits terminal failure with trace intact → delivery classification (`PermanentDeliveryError` settles dead immediately vs `TransientDeliveryError` retries via outbox without emitting `delivery_failed` until `onDead`) → `Effect.timeoutFail` bounds slow sends → fail-open delivery failure still advances path → `repeat` stops on ack (canceling pending wait + unsent deliveries) → dead-letter marks run `failed` → `handleEscalationStaleRunsCron` recovers orphaned runs → rowid-reuse workspace guard skips mismatched channel → SMS quota skip. |

### Commands

```sh
pnpm --filter @openstatus/db generate
pnpm --filter @openstatus/escalation test
node scripts/verify-test.mjs --filter=@openstatus/services
node scripts/verify-test.mjs --filter=@openstatus/workflows
pnpm --filter @openstatus/workflows build
pnpm verify
pnpm verify:full
```

---

## Pitfalls & Invariants

- **SQLite rowid reuse**: `escalation_path`, `escalation_run`, and `escalation_run_event` must use `AUTOINCREMENT`. Delivery handlers must check `notification.workspaceId === row.workspaceId` so a newly created channel reusing a deleted ID never receives another workspace's escalation.
- **Zero-wait loops**: Enforce statically in `validateEscalationPath` (every non-`end` path inside a `repeat` must hit at least one fixed `wait` — `branch` without `else`, nested `repeat` with `stopWhen`, and `wait_until` alone do **not** guarantee a wait) AND dynamically at runtime via `maxTransitionsPerTick`.
- **Dotted alert label keys**: Real-world K8s/OTel/Prometheus/Sentry labels routinely contain dots and slashes (e.g., `k8s.cluster.name`, `app.kubernetes.io/name`). Always resolve `attributes.*` and `trigger.attributes.*` via the shared `src/path.ts` helper, checking exact flat key match with `Object.hasOwn` before falling back to nested dot traversal.
- **Overnight `working_hours` across DST**: Compute `prevWeekday` via cyclic local weekday index `(weekdayIndex + 6) % 7` — never `nowMs - 86_400_000`, which skips a day on 23-hour spring-forward transitions.
- **Duplicate step execution**: Outbox delivery is at-least-once; the optimistic CAS on `(id, status = 'running', step_seq = expectedStepSeq)` guarantees each step commits, notifies, and schedules its next wait at most once.
- **Final `notify` before `end`**: When a tick emits notifications and completes in the same transaction, `escalation_run.status` becomes `completed` before the delivery worker claims those rows. Only skip deliveries on explicit halt states (`acknowledged`, `resolved`, `canceled`, `failed`), never on `completed`.
- **Multiple `notify` steps per tick**: Include `intentIndex` in `escalationDeliveryDedupKey` (`escalation_delivery:${runId}:${stepSeq}:${intentIndex}:${targetIndex}`) so two `notify` steps sharing a `stepSeq` never collide and drop the second alert.
- **Snapshot isolation**: Runs store `definitionSnapshot` at trigger time so editing or soft-deleting a path never corrupts active cursors.
- **Single migration**: Keep all DB additions in one Drizzle migration file (`pnpm check:migrations`).
- **Indefinite run retention in v1**: `escalation_run` and `escalation_run_event` rows are kept indefinitely in v1 (while `outbox` rows still prune after 30 days via `retentionDays`). Add a pruning cron later if volume warrants it.
- **Workflows env isolation**: Never assign `process.env` inside `apps/workflows` tests; inject deps/resolvers cleanly.

---

## Inbound Alert Sources Integration (Phase B)

The sibling **Inbound Alert Sources** plan owns webhook verification, decoding, declarative mapping, deduplication, and the `alert` lifecycle (`alert_source`, `alert_event`, `alert`, `alert_action`). Once both v1 slices land, connecting them requires **no changes** to `escalation_path`, `escalation_run`, or `alert` / `alert_source`:

- **Action config on `alert_source.action`**: add a new action variant alongside `none` and `declare_incident`:
  ```ts
  {
    type: "escalate";
    escalationPathId: number;
    autoResolve?: boolean; // default true
    minSeverity?: "critical" | "major" | "minor" | "info"; // default "minor" (skips "info" by default, matching incident behavior)
  }
  ```
- **Link row in `alert_action`**: record `target_type: "escalation_run"` (or `"page"`) with `target_id = run.id`. This is the **sole** relational link between `alert` / `alert_source` and `escalation_run` — no source columns exist on `escalation_run`.
- **Exact trigger mapping** (called inside the `ingest` worker's transaction via `ctx.db = tx` under `{ type: "alertSource"; sourceId; userId? }`; `alert` already guarantees at most one firing alert per `(source_id, dedup_key)`):
  - `idempotencyKey`: `` `alert:${alert.id}` `` (replay/retry safe)
  - `title`: `alert.title`, `summary`: `alert.description`, `severity`: `alert.severity`, `triggeredAt`: `alert.firstSeenAt`
  - `attributes`: `{ ...alert.labels, sourceUrl: alert.sourceUrl, alertSourceId: alert.sourceId, alertSourceKind: source.kind }` (so `field` conditions and notification templates can still reference `attributes.env`, `attributes.service`, `attributes.sourceUrl`, `attributes.alertSourceKind`, `severity`, etc.)
- **Repeat signals while firing**: when a duplicate trigger updates `alert.severity` or `alert.labels`, call `updateEscalationRunLiveState` on the linked active `escalation_run` so subsequent `branch` / `repeat.stopWhen` checks evaluate the latest alert state.
- **Alert resolve & expiry**: unlike incidents (where an alert resolve only appends a timeline entry), when `alert` resolves (or expires via `expire_after_minutes`) and `action.autoResolve !== false`, call `resolveEscalationRun` on the linked `escalation_run` to immediately halt escalation and cancel pending outbox rows.
- **Latency / in-process wake**: because the `ingest` lane runs inside `apps/workflows` alongside `escalations` and `escalation_deliveries`, `ingest` calls `outbox.wake("escalations")` right after triggering and `escalation-step` calls `outbox.wake("escalation_deliveries")`, removing extra 5 s polling hops between ingest and notification dispatch. (Only the initial `apps/server → ingest` poll remains if sub-5 s end-to-end latency is later needed.)
- **Content-based routing**: single-path routing on alert severity/labels works immediately via `branch` + `field`; multi-path routing rules can later sit between `alert` and `escalation_path` without modifying either engine's tables.
- **First-party monitors & incidents**: per the inbound-alert plan, monitors will additively emit native alerts later; declared incidents can also call `triggerEscalation` directly (passing `idempotencyKey: \`incident:${incident.id}\`` and any context in `attributes`).

---

## Follow-Up Phases (Out of Scope for v1)

- **Phase B — Inbound alerts, monitors & incidents**: Wire the inbound alert integration specified above (plus optional direct triggers from declared incidents in `packages/services/src/incident` and additive monitor native alerts).
- **Phase C — Schedules, rotations & user targets**: Add schedule/rotation/override tables, implement the real `ScheduleResolver`, add user contact methods, and support `type: "user"` and `type: "schedule"` delivery targets.
- **Phase D — Public API, MCP tools & Dashboard UI**: ConnectRPC / REST endpoints, agent MCP tools (`create_escalation_path`, `simulate_escalation_path`, `trigger_escalation`, `acknowledge_escalation`), and the visual escalation path builder powered by `toGraph(definition)`.
