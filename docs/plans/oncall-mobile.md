# On-Call Mobile App

## Context

We are building OpenStatus's on-call mobile app: an Expo (React Native) app whose job is to wake a responder with a push notification and let them acknowledge or resolve a page without opening the dashboard. It sits on top of the on-call escalation engine (plan in PR #3318, implementation in PR #3325) and the inbound alert sources already on `main`, and it supersedes the mobile, identity and paging parts (§7–§9) of the earlier consolidated on-call MVP draft.

Facts established during codebase exploration:

- **A page is an `escalation_run`.** The engine ships `escalation_run`, `escalation_run_event` (`notify_queued`, `delivery_succeeded`, `delivery_failed`, `delivery_skipped`, `acknowledged`, `resolved`, …) and the verbs `getEscalationRun`, `listEscalationRuns`, `listEscalationRunEvents`, `acknowledgeEscalationRun`, `resolveEscalationRun` in `packages/services/src/escalation`. `transitionEscalationRun` (`escalation/internal.ts`) records `acknowledgedBy = tryGetActorUserId(ctx.actor)` and calls `cancel(tx, { subjectKey: escalationRunSubjectKey(runId) })`. No `on_call_page` / `on_call_page_event` tables are needed.
- **Run states.** Acknowledge accepts only `running`; resolve accepts `running` and `acknowledged`. `commitEscalationStepTransition` (`escalation/runtime.ts`) marks a run `completed` in the same transaction that enqueues the final step's deliveries, and `escalation-delivery.ts` still delivers on `completed`. See [Open questions](#open-questions).
- **Push has a reserved seam.** `packages/escalation/src/schema.ts` already defines `{ type: "user"; userId; method?: "email" | "sms" | "slack_dm" }` (deferred, non-blocking warning), and `apps/workflows/src/outbox/handlers/escalation-delivery.ts` records `delivery_skipped` with `target-type-not-supported-in-v1` for every non-`channel` target. Push to a person's phone is the first real delivery for `user` targets.
- **OAuth 2.1 already exists** (`packages/services/src/oauth`, `apps/server/src/routes/oauth`, consent at `apps/dashboard/src/app/oauth/consent`): PKCE S256 only, public clients (`token_endpoint_auth_method: none`), RFC 7591 dynamic registration (`registerClient`, `POST /oauth/register`), access tokens `os_oat_…` (1 h), rotating refresh tokens (90 days, 30 s concurrent-refresh grace), `/oauth/revoke`, and a grant bound to one user, one workspace (picked on the consent screen) and a scope list. `revokeGrantsForUser` already runs on member removal (`member/internal.ts`, `reason: "member_removed"`) and account deletion. `apps/server`'s `validateKey` (`libs/middlewares/auth.ts`) accepts these tokens as an `apiKey` actor with `keyId: "oat_<grantId>"` and `createdById: grant.userId`, which the RPC adapter passes on as the actor's `userId`. This covers the draft's one-time code, opaque device token, 90-day lifetime, rotation and revocation without a second credential store.
- **One live grant per client and user.** `exchangeCode` (`oauth/exchange.ts`) revokes the user's other live grants for the same `clientId` (`re_consent`), across workspaces. A single shared client id for the app would therefore sign out a user's other phones. Revocation sets `revokedAt` and keeps the row; `pruneExpired` keeps every client that ever had a grant.
- **OAuth redirect constraints**: client `redirect_uris` must be an allowlisted `https` host, loopback, or a scheme in `ALLOWED_REDIRECT_SCHEMES` (`oauth/redirect-allowlist.ts`). `openstatus.dev` and its subdomains are already allowlisted hosts.
- **Scopes.** Escalation verbs require `incidents:*` and `requireFeature(ctx, "alerts")`. Every verb requires exactly one scope (`docs/SCOPES.md`). The legacy `read` / `write` umbrellas satisfy every group (`auth/matches-scope.ts`), so a new scope group cannot keep broad tokens out; only a client or actor check can. `escalation` is not in `FOLDER_GROUP` (`tooling/oxlint/lib/scope-groups.js`).
- **Public vs. internal protos.** `packages/proto/api` is the customer API: pushed to the Buf registry (`buf push api`, `.github/workflows/buf-push.yml`), held by `buf breaking api` on every PR (`.github/workflows/proto-check.yml`), rendered to the public OpenAPI under `/rpc`, and checked by `pnpm check:rpc`. `packages/proto/internal` (today: the private-location protocol) gets none of these, so a service defined there can change freely.
- **One RPC router today.** `apps/server/src/routes/rpc/router.ts` builds the Connect router with the error, logging, auth, scope, validation and tracking interceptors; `mountRpcRoutes` serves it at `/rpc/*`.
- **No mobile app exists yet.** `pnpm-workspace.yaml` includes `apps/*`, so `apps/oncall-mobile` joins turbo, `pnpm verify` (format, oxlint, `check:*`, tsc) and the shared catalog. The default catalog pins `react` for Next; Expo pins its own exact `react` / `react-native`. `minimumReleaseAge: 1440` delays every new dependency by a day.
- **Generated protobuf TS** (`packages/proto/gen/ts`, `@bufbuild/protobuf` v2, `@connectrpc/connect` 2.3.0) is pure TS and usable from React Native through a fetch-based Connect transport (unary, JSON).
- **JSON columns validated by zod are an existing pattern** (`escalation_path.definition`, `page.configuration`, `private_location.metadata`).
- **Effect boundary (ADR-0002)** applies unchanged: Effect only at the Expo HTTP timeout/classification boundary in `apps/workflows`.

---

## Decisions (interviewed & confirmed)

| Decision | Choice |
| --- | --- |
| Page model | A page is an `escalation_run`; its timeline is `escalation_run_event`. No parallel page model and no page-specific service verbs. |
| API surface | One hidden ConnectRPC service, `openstatus.oncall_mobile.v1.OnCallMobileService`, defined in `packages/proto/internal` and served by a second router at `/oncall-mobile/*` in `apps/server`. Not in the Buf registry, the OpenAPI docs or `buf breaking`, so it can change until we publish it. Handlers are thin adapters over the escalation verbs and the `oncall-device` verbs. No public escalation or device service in v1; engine Phase D adds the public escalation API. No dashboard API route handlers and no tRPC for mobile. |
| Scopes | No new scope group. The app requests `incidents:read incidents:write`; every verb it reaches still runs `requireScope(ctx, "incidents:*")`. Device verbs are new rows under `incidents:*`. |
| Mobile grant restriction | A grant whose client's only redirect URI is the mobile callback is a mobile grant. The hidden router accepts only mobile grants; `/rpc`, `/v1` and `/mcp` reject them. The hidden service is therefore the complete list of what an app token can do (see [Security](#security)). |
| Device revocation | Per phone, from the dashboard (On-call → Responders, and Connected apps) or from the app ("Sign out this phone"), through the existing `revokeGrant`. Takes effect on the next request; the device row stays as "Revoked". |
| Identity | Existing OAuth 2.1 authorization-code + PKCE. One grant = one user + one workspace + one install. Refresh token in SecureStore. Sign-out calls `/oauth/revoke`. |
| OAuth client | One dynamically registered public client per install (`POST /oauth/register` on first sign-in, `client_id` kept in SecureStore). The existing one-grant-per-client rule then means one grant per phone: a second phone never revokes the first, and re-signing in on the same phone replaces its own grant. Each install shows as its own row in Connected apps. Redirect via universal / App Link `https://app.openstatus.dev/oauth/mobile/callback`; fallback if spike S2 fails: `openstatus-oncall:` in `ALLOWED_REDIRECT_SCHEMES` with a justification. |
| Device configuration | Phone-reported state is one JSON column, `deviceConfiguration`, validated by a zod discriminated union on `platform` (`ios` / `android`). Columns only for what the server owns, indexes or updates conditionally. New permission fields need no migration. |
| Who is paged (v1) | `user` targets with `method: "push"` (the default when `method` is omitted). Schedule targets (primary / secondary / override) arrive with engine Phase C; the app gains a roster then. |
| Push transport | Expo Push Service through a small `fetch` client in `apps/workflows` (send, tickets, receipts). No `expo-server-sdk` dependency. Enhanced push security on, so only tokens of our Expo project can be pushed to. |
| Delivery guarantee | At least once per device. One outbox row per device, so devices retry independently; a send that times out after Expo accepted it is retried and can reach the phone twice. |
| Fan-out granularity | One `escalation.delivery` row per `user` target fans out to one `oncall.push` row per active device. |
| Roster snapshot | Devices are resolved once per delivery and recorded on its `notify_queued` event. A retry reuses that recorded list (even an empty one). Later device changes only affect later steps. |
| Readiness | Computed live from device rows, in a fixed precedence (Unreachable → Unknown → Setup incomplete → Limited → Ready). Never stored as a flag. |
| Capability set (A+) | Sign in, register device, report permission / DND state, test page, page list, page detail with timeline, acknowledge (notification action and in-app), resolve. No configuration on mobile. |
| Acknowledge semantics | Server-confirmed only. No optimistic success, no offline queue. A repeat ack or ack after resolve renders the current state ("Already acknowledged by Rui at 09:03"). |
| Lifecycle pushes | Unchanged from the engine: no automatic follow-up push on ack / resolve in v1. |
| Delivery failure | Fail-open, as in the engine: a terminal push failure records `delivery_failed`; the path keeps its fixed waits. Escalating immediately on terminal failure is deferred (engine semantics change). |
| Timezones | Every time shown in the device's current timezone with its zone label. Never affects routing. |
| Naming | App `apps/oncall-mobile` (`@openstatus/oncall-mobile`); hidden API `openstatus.oncall_mobile.v1` at `/oncall-mobile/*`; services folder `packages/services/src/oncall-device`; table `oncall_device`; outbox `oncall.push` / `oncall.push_receipt` on lane `oncall_push`; Android channels `oncall-critical` / `oncall-default`. |
| Repo location | `apps/oncall-mobile`, Expo Router, built by EAS, excluded from Vercel and Docker images. |

### Superseded draft items

| Draft (§) | Replaced by |
| --- | --- |
| One-time code handoff + opaque device token (§9.4–9.5) | OAuth PKCE + rotating refresh token (existing), one client per install |
| Dashboard API route handlers for mobile (§2.8, §16.3) | Hidden `OnCallMobileService` ConnectRPC in `apps/server` |
| `on_call_page`, `on_call_page_event` (§6.7) | `escalation_run`, `escalation_run_event` |
| `oncall` lane, delayed `oncall.escalation` rows (§5.3) | Engine `escalations` lane |
| Terminal delivery failure escalates immediately (§5.3, §8.5) | Deferred; engine is fail-open |
| Membership-only, no scopes (§11) | `incidents:*` on the app's grant (OAuth grants require scopes) |
| Device-token routes check membership (§9.2) | Grant revocation on member removal (existing) + delivery-time membership check |

---

## Phase 0 — Spikes & External Setup

Run before building the app; each spike has a recorded fallback.

| Spike | Question | Fallback |
| --- | --- | --- |
| S1 Background ack | Does an `expo-notifications` category action (`opensAppToForeground: false`, `isAuthenticationRequired: true`) reach JS and complete an authenticated RPC from a killed app on iOS and Android? | Action opens the app to the foreground and acknowledges immediately with visible confirmation. |
| S2 Universal-link OAuth | Does `WebBrowser.openAuthSessionAsync` complete with an https App Link / universal-link redirect on current iOS and Android, with a dynamically registered client? | Custom-scheme redirect + allowlist entry. |
| S3 DND bypass | iOS `interruptionLevel: "critical"` (entitlement) and `"time-sensitive"` (without); Android channel `bypassDnd: true` after notification-policy access. Does each wake a face-down phone in DND? | Ship Time Sensitive; readiness reports Limited. |
| S4 Monorepo | Do Expo, Metro and EAS work with pnpm isolated installs, exact `react` / `react-native` pins outside the default catalog, `@openstatus/proto` generated from `packages/proto/internal`, and `pnpm verify`? | Named catalog `catalogs.mobile` plus Metro `watchFolders`. |
| S5 Push token binding | With enhanced push security, does Expo reject a send to a token from another Expo project? Can a repeated page collapse into one notification (collapse id / tag) on both platforms? | Without rejection: accept only tokens registered through our app build (check the token's project on registration if Expo exposes it). Without collapse: the app drops a second notification for the same `(runId, stepSeq)` when it is in the foreground; duplicates are otherwise accepted. |

External setup, started on day one: Apple Developer team and bundle id, **Critical Alerts entitlement application**, Time Sensitive entitlement, APNs key uploaded to EAS, Firebase project with FCM v1 credentials in EAS, `EXPO_ACCESS_TOKEN` with enhanced push security enabled, TestFlight and Play internal track, one physical iPhone and one physical Android.

---

## Phase 1 — Push Target & Escalation Verb Extensions

Builds on PR #3325. Additive: no verb changes scope and no new scope group.

### Engine target (`packages/escalation`)

```ts
| {
    type: "user";
    userId: number;
    /** Defaults to "push". Only "push" is delivered in v1; other methods warn and skip. */
    method?: "push" | "email" | "sms" | "slack_dm";
  }
```

- `validateEscalationPath`: no warning for `user` + `push`; keep the deferred warning for `email`, `sms`, `slack_dm` and for `schedule` targets.
- `describeEscalationPath` labels gain `users?: Record<number, { name: string }>` so outlines render `→ Ana (push)`.
- `packages/services/src/escalation/create-path.ts` / `update-path.ts`: every `user` target's `userId` must be a member of `ctx.workspace.id` (existence-only membership query in `escalation/internal.ts`, beside the channel ownership check). Users without a Ready device produce non-blocking warnings in the response.

### Escalation verbs (`packages/services/src/escalation`)

The hidden API calls these verbs; the dashboard gets the same additions.

- `transitionEscalationRunInputSchema` gains optional `surface: "dashboard" | "api" | "mobile_notification" | "mobile_app"`, stored with the actor in the event metadata (`{ userId, surface }`). `acknowledgeEscalationRun` and `resolveEscalationRun` pass it through.
- `listEscalationRuns` gains `pagedUserId?: number` (runs with a push delivery event for that user) and a cursor, and orders open runs first. The app passes its own user id for the "Paged me" filter.
- `docs/SCOPES.md`: `oncall-device` verbs added to the `incidents:read` / `incidents:write` verb rows (`pnpm check:scopes`). No new group, no API-key or consent-screen change.
- `tooling/oxlint/lib/scope-groups.js`: `FOLDER_GROUP["oncall-device"] = "incidents"`.

---

## Phase 2 — Database Schema & Migration (`packages/db`)

One Drizzle migration (`pnpm --filter @openstatus/db generate`). Export from `packages/db/src/schema/index.ts` and add `"./src/schema/oncall"` to `packages/db/package.json`.

### `oncall_device` (`packages/db/src/schema/oncall/device.ts`)

| Column | Type / rule |
| --- | --- |
| `id` | `integer("id").primaryKey({ autoIncrement: true })` (audit and outbox keys) |
| `workspaceId` | FK `workspace.id`, `onDelete: "cascade"` |
| `userId` | FK `user.id`, `onDelete: "cascade"` |
| `grantId` | FK `oauth_grant.id`, `onDelete: "cascade"`. The grant the device currently delivers for; re-pointed on re-sign-in. |
| `installationId` | text, UUID generated by the app and kept in SecureStore |
| `expoPushToken` | text, nullable until notification permission is granted |
| `tokenInvalidatedAt` | nullable timestamp |
| `deviceConfiguration` | `text("device_configuration", { mode: "json" }).$type<DeviceConfiguration>()`, nullable until the first state report |
| `testNonce`, `testSentAt`, `testAckedAt` | test-page handshake, written by the server |
| `lastReportedAt`, `lastDeliveredAt` | nullable timestamps, written by the server |
| `createdAt`, `updatedAt` | `sql\`(strftime('%s', 'now'))\`` defaults |

Indexes: unique `installationId` (one row per install); unique `expoPushToken` where `expoPushToken IS NOT NULL`; `(workspaceId, userId)`; `grantId`.

### `deviceConfiguration` (`packages/db/src/schema/oncall/validation.ts`)

Everything the phone reports about itself, as one JSON value:

```ts
const base = {
  deviceName: z.string().max(100),
  appVersion: z.string().max(32),
  osVersion: z.string().max(32),
  notificationPermission: z.enum(["granted", "provisional", "denied", "undetermined"]),
};

export const deviceConfigurationSchema = z.discriminatedUnion("platform", [
  z.object({
    platform: z.literal("ios"),
    ...base,
    criticalAlerts: z.enum(["granted", "denied", "not_requested"]),
    timeSensitive: z.boolean(),
  }),
  z.object({
    platform: z.literal("android"),
    ...base,
    dndAccess: z.boolean(),
    channelBypassDnd: z.boolean(),
  }),
]);

export type DeviceConfiguration = z.infer<typeof deviceConfigurationSchema>;
```

- **Strict on write**: `registerDevice` and `reportDeviceState` parse with the schema and reject invalid input.
- **Tolerant on read**: readers `safeParse`; a stored value that no longer parses (written by an older app build) reads as `null`, so readiness becomes Unknown and the row still lists.
- **Platform is fixed per install**: a report whose `platform` differs from the stored one is rejected.
- Nothing filters on these fields in SQL; readiness, the push message and the dashboard read them in TypeScript.

**Active device** (single helper, used at fan-out and again at send):

```text
oauth_grant.revoked_at IS NULL
AND oauth_grant.refresh_token_expires_at > now
AND oncall_device.token_invalidated_at IS NULL
AND oncall_device.expo_push_token IS NOT NULL
AND user is still a member of oncall_device.workspace_id
```

### Audit catalog (`packages/db/src/schema/audit_logs/validation.ts`)

```ts
const oncallDeviceActions = [
  action("oncall_device.create", "oncall_device", intId),
  action("oncall_device.update", "oncall_device", intId),
  action("oncall_device.delete", "oncall_device", intId),
] as const;
```

- `docs/AUDIT_LOGS.md`: `oncall_device` with `expoPushToken` redacted.
- `docs/EVENTS.md`: `oncall_device` under "Audited entities without events".
- Device state reports and worker writes (`deviceConfiguration`, `lastReportedAt`, `lastDeliveredAt`, `tokenInvalidatedAt`) are telemetry / bookkeeping: inline `openstatus/services-mutation-guards` disable with a reason and a row under "Mutations without an audit row".

---

## Phase 3 — Services Layer & Outbox Kinds (`packages/services/src/oncall-device`)

Add `./oncall-device` and `./oncall-device/kinds` exports to `packages/services/package.json`. One file per verb plus `internal.ts` (ADR-0001 layout). Each verb opens with `requireScope(ctx, "incidents:read" | "incidents:write")`, then `requireFeature(ctx, "alerts")`.

Verbs that write the caller's own device row need the grant it belongs to: `grantIdFromActor(ctx.actor)` (`packages/services/src/oauth`) parses `oat_<grantId>` from an `apiKey` actor's `keyId` and throws `ForbiddenError` for any other actor. This is a data requirement (`grantId` is not null), not an access boundary.

### Verbs

| Verb | Scope | Audit | Behaviour |
| --- | --- | --- | --- |
| `registerDevice` | `incidents:write` | `oncall_device.create` / `.update` | One transaction. Upsert by `installationId`, (re)binding the row to the actor's user, workspace and grant, with the push token and an optional `deviceConfiguration`. If another row holds the same push token: take it over (clear its token) when that row's grant is no longer live or belongs to the same user; otherwise `ConflictError`. Clears `tokenInvalidatedAt` when the push token changes. |
| `reportDeviceState` | `incidents:write` | — (telemetry) | Replaces `deviceConfiguration` and sets `lastReportedAt` on the caller's own device. |
| `unregisterDevice` | `incidents:write` | `oncall_device.delete` | Own device only. Called before `/oauth/revoke` on sign-out. |
| `getDeviceSession` | `incidents:read` | — | Workspace name, user, the grant's scopes. A disabled `alerts` feature surfaces as its usual error, which the app shows as "On-call is not enabled for this workspace". |
| `listMyDevices` | `incidents:read` | — | Own devices with computed readiness. |
| `listResponderReadiness` | `incidents:read` | — | Best-device readiness per workspace member (dashboard and path warnings), with each device's name and platform from `deviceConfiguration`, `grantId`, grant `lastUsedAt` and whether the grant is revoked. |
| `sendTestPush` | `incidents:write` | — | Own device only. Sets `testNonce` / `testSentAt` and enqueues `oncall.push` (`kind: "test"`, high urgency). |
| `acknowledgeTestPush` | `incidents:write` | — | Nonce match sets `testAckedAt`. |

Pages are read and acted on through the escalation verbs (Phase 1), not through this folder.

### Readiness (`oncall-device/readiness.ts`, pure)

`computeReadiness(device, grant, now)`, first match wins:

| Order | Level | Rule |
| --- | --- | --- |
| 1 | Unreachable | Grant revoked or expired, token missing or invalidated, or `notificationPermission` denied. |
| 2 | Unknown | No `deviceConfiguration` (never reported, or no longer parses), or no report for more than 30 days. |
| 3 | Setup incomplete | Permission undetermined, or test not acknowledged since the last token change. |
| 4 | Limited | Permission provisional, or no full DND bypass (iOS without `criticalAlerts: "granted"`, Android without `dndAccess` and `channelBypassDnd`). |
| 5 | Ready | Everything else: permission granted, test acknowledged, full DND bypass. |

A user's readiness is their best device; a user with no device is Unreachable.

### Outbox kinds (`oncall-device/kinds.ts`, Edge-safe)

```ts
export const oncallPush = defineKind({
  kind: "oncall.push",
  lane: "oncall_push",
  payload: z.object({
    deviceId: z.number().int(),
    workspaceId: z.number().int(),
    userId: z.number().int(),
    kind: z.enum(["page", "test"]),
    runId: z.number().int().nullable(),
    nodeId: z.string().nullable(),
    stepSeq: z.number().int().nullable(),
    urgency: z.enum(["high", "low"]),
    title: z.string(),
    body: z.string(),
    testNonce: z.string().nullable(),
  }),
  deadlineSeconds: 120,
  retentionDays: 30,
});

export const oncallPushReceipt = defineKind({
  kind: "oncall.push_receipt",
  lane: "oncall_push",
  payload: z.object({
    deviceId: z.number().int(),
    workspaceId: z.number().int(),
    runId: z.number().int().nullable(),
    nodeId: z.string().nullable(),
    /** The token the ticket was issued for; outcomes apply only while the device still holds it. */
    expoPushToken: z.string(),
    ticketId: z.string(),
  }),
  deadlineSeconds: 3_600,
  retentionDays: 30,
});
```

- Page pushes use `subjectKey = escalationRunSubjectKey(runId)`, so the existing ack / resolve / cancel `cancel(tx, { subjectKey })` also cancels unsent device pushes. Receipt rows use `oncall_receipt:${runId}` so acknowledging never hides a delivery failure.
- `dedupKey`: `oncall_push:${runId}:${stepSeq}:${nodeId}:${userId}:${deviceId}` for pages, `oncall_push_test:${deviceId}:${testNonce}` for tests. This prevents duplicate rows, not duplicate sends (see Delivery guarantee).
- `orderingKey: null`: devices are pushed concurrently.

### Worker-side helpers (`oncall-device/runtime.ts`)

Annotated as worker bookkeeping, matching `escalation/runtime.ts`.

- `fanOutUserPush({ run, payload })`: one transaction. If a `notify_queued` event for `(runId, stepSeq, nodeId, userId)` already exists, reuse its `deviceIds` (a retry after a crash). Otherwise load active devices for `(workspaceId, userId)` and record `notify_queued` with metadata `{ userId, deviceIds }`, including `deviceIds: []` alongside `delivery_skipped` (`no-active-device`). Then enqueue one `oncall.push` per recorded device; `dedupKey` makes re-enqueueing a no-op.
- `recordPushOutcome`, `markDeviceTokenInvalid(deviceId, expoPushToken)` and `touchDeviceDelivered(deviceId, expoPushToken)`: conditional updates that do nothing when the device's current token differs.

---

## Phase 4 — Workflows Runtime (`apps/workflows`)

### Lane (`apps/workflows/src/outbox/index.ts`)

```ts
oncall_push: { batch: 50, concurrency: 10, pollMs: 5_000 },
```

### Handlers (`apps/workflows/src/outbox/handlers/`)

1. **`escalation-delivery.ts`**: replace the non-`channel` skip with a branch. `target.type === "user" && (target.method ?? "push") === "push"` → `fanOutUserPush`, then `outbox.wake("oncall_push")`. Other `user` methods and `schedule` targets keep the deferred skip.
2. **`expo-push.ts`**: plain `fetch` client for `POST https://exp.host/--/api/v2/push/send` and `/push/getReceipts` with `Authorization: Bearer ${EXPO_ACCESS_TOKEN}`. Config resolved once at module scope and injected into handlers; tests pass a fake client and never mutate `process.env`.
3. **`oncall-push.ts`** (`oncall.push`):
   - Reload the device; skip when missing, when `workspaceId` / `userId` differ from the payload (rowid-reuse guard), or when inactive.
   - Pages: skip on explicit halt states (`acknowledged`, `resolved`, `canceled`, `failed`); `completed` still delivers, as in the engine.
   - Message, from the parsed `deviceConfiguration`: high urgency → iOS `interruptionLevel: "critical"` with `sound: { critical: true, name: "page.caf", volume: 1 }` when `criticalAlerts` is granted, else `"time-sensitive"`; Android `channelId: "oncall-critical"`, `priority: "high"`. Low urgency → `"active"` / `"oncall-default"`. A missing or unparseable configuration sends the iOS `"time-sensitive"` / Android `"oncall-critical"` defaults. `categoryId: "oncall-page"`. `data: { runId, stepSeq, workspaceId, deviceId, kind, testNonce }`. Title capped at 64 chars, body at 178. No attributes, payloads or secrets.
   - `Effect.tryPromise` + `Effect.timeoutFail` around the send. Ticket `DeviceNotRegistered` → invalidate the token that was sent to, `delivery_failed`, `dead`. Other ticket errors and 4xx → `dead`. 5xx, network, timeout → throw for outbox backoff (a timed-out send may already have been accepted; the retry can duplicate it).
   - Ticket ok → `delivery_succeeded` (summary "accepted by Expo") and enqueue `oncall.push_receipt` with the sent token and `delaySeconds: 60`.
4. **`oncall-push-receipt.ts`**: receipt not ready → throw (outbox backoff). Receipt error → `delivery_failed` with the Expo error code only; `DeviceNotRegistered` also calls `markDeviceTokenInvalid` with the payload's token. Receipt ok → `touchDeviceDelivered` with the payload's token. A token rotated in between is left alone.
5. **`onDead`**: record `delivery_failed` once and report to Sentry, sharing the escalation dead-letter reporter.

---

## Phase 5 — Hidden API (`packages/proto/internal` & `apps/server`)

### Proto

`packages/proto/internal/oncall_mobile/v1/{oncall_mobile,service}.proto`, package `openstatus.oncall_mobile.v1`, service `OnCallMobileService`. `DeviceConfiguration` is a message with a `oneof platform { IosConfiguration ios; AndroidConfiguration android; }` mirroring the zod union.

| RPC | Verb |
| --- | --- |
| `GetSession` | `getDeviceSession` |
| `RegisterDevice`, `ReportDeviceState`, `UnregisterDevice`, `ListMyDevices` | `oncall-device` verbs |
| `SendTestPush`, `AcknowledgeTestPush` | Test handshake |
| `ListPages(status?, pagedMe, cursor)` | `listEscalationRuns` (`pagedMe` → `pagedUserId` = the caller) |
| `GetPage(id)` | `getEscalationRun` + `listEscalationRunEvents`, with path name and actor display names |
| `AcknowledgePage(id, surface)`, `ResolvePage(id, surface, note?)` | `acknowledgeEscalationRun`, `resolveEscalationRun`. `ConflictError` maps to `FAILED_PRECONDITION` carrying the current run. |

- `packages/proto/package.json`: a `buf:ts:internal` script (`buf generate --path internal/oncall_mobile --template buf.gen.ts.yaml`) and an `./oncall_mobile/v1` export. The Go template and the OpenAPI template keep their current paths, so the service never reaches the public docs.
- Not pushed (`buf push api` only), not covered by `buf breaking api`, not scanned by `pnpm check:rpc`. Breaking changes are allowed until the service moves to `packages/proto/api`; the app ships with a minimum supported version check in `GetSession` instead.

### Router (`apps/server/src/routes/oncall-mobile/`)

- `router.ts`: a second `createConnectRouter` with the same error, logging, auth, scope and validation interceptors as `routes/rpc/router.ts`, and only `OnCallMobileService`. No tracking interceptor (no public API analytics).
- `index.ts`: `mountOnCallMobileRoutes(app)` at `/oncall-mobile/*`, the same adapter shape as `mountRpcRoutes`. Mounted in `apps/server/src/index.ts`, outside `/rpc`, so it is absent from the OpenAPI route and the `/rpc` rate-limit and shed classifiers; it gets its own rate-limit group.
- Scope: the interceptor maps `openstatus.oncall_mobile.v1.OnCallMobileService` to `incidents` through a map local to this router.
- Handlers in `apps/server/src/routes/oncall-mobile/handlers/` are thin adapters; config resolved once (`apps/server/AGENTS.md`).

### Mobile grant restriction

- `verifyAccessToken` (`packages/services/src/oauth/verify.ts`) also returns `mobile: boolean`: the grant's client has exactly one redirect URI and it is the mobile callback (or the S2 fallback scheme). The rule only removes access, so a third-party client registering the same redirect URI gains nothing; no column migration.
- `validateKey` (`apps/server/src/libs/middlewares/auth.ts`) carries the flag on the resolved key. It is the single entry for V1, RPC, MCP and the hidden router.
- The hidden router rejects any credential that is not a mobile grant (API keys, other OAuth clients) with `PERMISSION_DENIED`.
- `/rpc`, `/v1` and `/mcp` reject mobile grants with 403 / `PERMISSION_DENIED`.
- This is an extra transport gate. The service-level `requireScope` stays the real gate (`apps/server/AGENTS.md`).

---

## Phase 6 — Dashboard (minimal)

- On-call tab **Responders** (`apps/dashboard/src/app/(dashboard)/on-call/responders`): members, best-device readiness, devices (name, platform, readiness, last used, last report, last delivery). A per-device **Revoke** button calls the existing `oauth.revokeGrant` tRPC procedure with the device's `grantId`: members revoke their own phones, owners and admins anyone's, and the grant revocation is audited. Revoked devices show as "Revoked"; a later sign-in on that phone re-binds the same row.
- Each install also appears under Settings → Integrations → Connected apps as "OpenStatus On-Call · <device name>" with the existing Revoke button. Its description covers mobile devices as well as MCP clients.
- Serve `/.well-known/apple-app-site-association` and `/.well-known/assetlinks.json` from `apps/dashboard` (spike S2). `/oauth/mobile/callback` renders a static "Open the OpenStatus On-Call app" page that never echoes the query string, with the headers in [Security](#security).
- The engine Phase D path editor shows readiness warnings for `user` targets.

---

## Phase 7 — Mobile App (`apps/oncall-mobile`)

### Stack

Current stable Expo SDK at kickoff with the New Architecture; Expo Router; TanStack Query; `@connectrpc/connect-web` transport (`useBinaryFormat: false`, unary only, base URL `${API_URL}/oncall-mobile`) over `@openstatus/proto/oncall_mobile/v1`; `expo-auth-session`, `expo-web-browser`, `expo-secure-store`, `expo-notifications`, `expo-task-manager`, `expo-localization`. A local Expo module `modules/notification-policy` (Kotlin) reads `isNotificationPolicyAccessGranted` and opens `ACTION_NOTIFICATION_POLICY_ACCESS_SETTINGS`. Config plugins add iOS `usernotifications.critical-alerts`, `usernotifications.time-sensitive` and associated domains. No dependency on `@openstatus/escalation`, `@openstatus/db` or `@openstatus/ui`.

### File layout

```text
apps/oncall-mobile/
├── app.config.ts            # bundle ids, plugins, entitlements, allowBackup: false, EAS project id
├── eas.json                 # development, preview (TestFlight / Play internal), production
├── modules/notification-policy/
└── src/
    ├── app/                 # Expo Router
    │   ├── (auth)/sign-in.tsx
    │   ├── (onboarding)/{permissions,dnd,test-page}.tsx
    │   ├── (tabs)/pages/index.tsx      # "Paged me" by default, toggle for all runs
    │   ├── (tabs)/pages/[id].tsx       # detail, timeline, acknowledge / resolve
    │   └── (tabs)/device.tsx           # readiness in words, sign out this phone
    ├── auth/                # client registration, PKCE + state, SecureStore (AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY), single-flight refresh
    ├── rpc/                 # bearer interceptor, 401 → refresh → retry once
    ├── notifications/       # channels, "oncall-page" category, response + background task
    ├── device/              # build DeviceConfiguration, register, report state on launch / foreground / permission change
    └── lib/time.ts          # device-local display with zone label
```

### Flows

1. **Sign in**: if SecureStore has no `client_id`, `POST /oauth/register` (`client_name: "OpenStatus On-Call · <device name>"`, the callback URL as the only `redirect_uri`) and store it → PKCE with `scope=incidents:read incidents:write` and a random `state` checked on return → consent (workspace picked) → tokens in SecureStore with `keychainAccessible: AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY` (a background ack can read them while locked; they never leave the phone in a backup) → `GetSession`.
2. **Onboarding**: explain → request notifications (`allowCriticalAlerts`, `allowTimeSensitive` on iOS) → create Android channels (`oncall-critical` at max importance with `bypassDnd`, `oncall-default`) → DND access → `RegisterDevice` + `ReportDeviceState` → `SendTestPush` → acknowledge the test from the notification → readiness shown in words. Setup completes only after the test acknowledgement.
3. **Page**: the notification's "Acknowledge" action calls `AcknowledgePage(surface: "mobile_notification")` and posts a local confirmation or failure notification; tapping opens `pages/[id]`.
4. **Failure states**: expired or revoked grant → sign-in, preserving `runId` for after re-auth. Offline → explicit error with retry (no queue). Already acknowledged or resolved → current state. App below the minimum version from `GetSession` → "Update the app".
5. **Token hygiene**: re-register on every launch (Expo tokens rotate). "Sign out this phone" = `UnregisterDevice` → `/oauth/revoke` → wipe tokens from SecureStore, keep `client_id` and `installationId` so the next sign-in on this phone replaces its own grant. A 401 after a dashboard revoke wipes tokens the same way.

### Monorepo integration

- `@openstatus/oncall-mobile`'s `package.json` exposes `typecheck` and `lint` so `pnpm verify` covers the app; no turbo `build` task (EAS builds outside turbo).
- `react` / `react-native` pinned through `catalogs.mobile`, not the default catalog used by Next.
- Excluded from Vercel ignore-build and dofigen / Docker images. `allowBuilds` entries only for packages spike S4 proves need them.

---

## Security

### Stolen app token

| Layer | Measure |
| --- | --- |
| Existing server behaviour | Access tokens live 1 h and are stored hashed. Refresh tokens rotate; reusing an old one revokes the whole grant (`oauth/refresh.ts`, `refresh_reuse`), so a thief and the real app using the same refresh token sign each other out. Every action is audited against `oat_<grantId>`. |
| Storage on the phone | iOS Keychain `AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY` (excluded from backups and device migration). Android `allowBackup: false` in `app.config.ts`. |
| Leaks from the app | No token in logs, notification `data` or deep links. Sentry `beforeSend` / `beforeBreadcrumb` strip `Authorization` headers and token-shaped strings. |
| Blast radius | Mobile grant restriction (Phase 5): only `OnCallMobileService` at `/oncall-mobile/*`. No `/rpc`, no V1, no MCP. A thief can read, acknowledge and resolve pages and manage that phone's device row, nothing else. |
| Detection and response | Last used per device in Responders. Per-phone revoke from the dashboard or the app, effective on the next request. Member removal revokes every phone. |

### CSRF, CSP, SSRF

These protect browser sessions and server-side fetches. They do not stop a stolen bearer token from being used, which is what the measures above are for. Where they apply to this plan:

- **CSRF.** The app authenticates with an `Authorization: Bearer` header and never sends cookies, so the API calls it makes cannot be forged cross-site. The OAuth sign-in is protected by PKCE plus a random `state` the app checks on return (login CSRF, code injection). The `/oauth/register` endpoint is public by design and creates nothing usable without a consent.
- **CSP and related headers.** The app renders no web content. The two web pages in the flow get headers from `apps/dashboard`: `/oauth/consent` gets `Content-Security-Policy: frame-ancestors 'none'` (no clickjacking of the consent button by a lookalike client); `/oauth/mobile/callback` gets `frame-ancestors 'none'`, `Referrer-Policy: no-referrer` and `Cache-Control: no-store`, so an authorization code that lands there in a browser does not leak through a referrer or cache.
- **SSRF.** The plan adds no server-side fetch of a user-supplied URL. The Expo endpoints are constants in `apps/workflows`; per-install dynamic registration stores redirect URIs without fetching them (CIMD fetches keep their existing blocklist in `oauth/cimd.ts`); device names and push tokens are stored as text and only sent to Expo.

---

## Phase 8 — Verification & Test Plan

### Test matrix

| Layer | Files | Cases covered |
| --- | --- | --- |
| Engine (`@openstatus/escalation`) | `packages/escalation/src/__tests__/*.test.ts` | `user` + `push` (and omitted `method`) validates without warning; `email` / `sms` / `slack_dm` still warn; `describeEscalationPath` renders user labels; JSON Schema snapshot updated. |
| DB (`@openstatus/db`) | `packages/db/src/schema/oncall/*.test.ts` | `deviceConfigurationSchema` accepts each platform, rejects iOS fields on Android and vice versa, rejects an unknown `platform`. |
| Services (`@openstatus/services`) | `packages/services/src/oncall-device/__tests__/*.test.ts`, `escalation/__tests__/*.test.ts`, `oauth/__tests__/*.test.ts` | Device verbs: `incidents:read` rejected on write verbs; a plain API key cannot register a device. `registerDevice` upserts by `installationId` and re-binds on a new grant; token takeover from a dead grant or the same user succeeds, from another user's live grant conflicts; audit rows via `readAuditLog` with the push token redacted. `reportDeviceState` rejects invalid configuration and a platform change; a stored configuration that no longer parses reads as Unknown. Escalation: ack / resolve record `surface` and the OAuth user as actor; `listEscalationRuns` `pagedUserId` filter and cursor. OAuth: two clients for the same user and workspace keep two live grants; re-consent on one client revokes only that client's grant; `verifyAccessToken` sets `mobile` only for a client whose sole redirect URI is the mobile callback. Path create rejects a non-member `userId`. `computeReadiness` table in precedence order (revoked over stale, stale over setup, untested = Setup incomplete, provisional / Time Sensitive / Android without DND = Limited, best-of-devices). Revoked grant and removed member make the device inactive. `fanOutUserPush` retry reuses the recorded `deviceIds`, including an empty list. Receipt outcome for an old token leaves a rotated token valid. |
| Workflows (`@openstatus/workflows`) | `apps/workflows/src/outbox/oncall-push.integration.test.ts` | Fake Expo client, `defineTestConfig({ database: true })`: trigger with a `user` target fans out to two devices and both push; retried delivery row does not add a device registered in between; ack before claim cancels unsent `oncall.push` rows; final `notify` before `end` still delivers on `completed`; iOS critical vs. time-sensitive chosen from `deviceConfiguration`, defaults when it is missing; `DeviceNotRegistered` ticket and receipt invalidate only the sent token; 5xx retries, 4xx settles dead; `Effect.timeoutFail` bounds slow sends; rowid-reuse guard skips a mismatched device; revoked grant skips; test push plus nonce ack sets `testAckedAt`. |
| Server (`@openstatus/server`) | `apps/server/src/routes/oncall-mobile/**/*.test.ts`, `apps/server/src/libs/middlewares/validate-key.test.ts` | Hidden router: a mobile grant reaches every `OnCallMobileService` method; an API key and a non-mobile OAuth grant with the same scopes are denied; a mobile grant without `incidents:*` is denied; `AcknowledgePage` conflict → `FAILED_PRECONDITION` with state. Public surfaces: a mobile grant is denied on `/rpc` (e.g. `StatusReportService`), V1 and MCP; a non-mobile client is unaffected. A revoked grant gets 401 on the next call. The OpenAPI output contains no `oncall_mobile` path. |
| Dashboard (`@openstatus/dashboard`) | Responders tab + headers | Revoke button calls `oauth.revokeGrant`; a member cannot revoke another member's phone; `/oauth/consent` and `/oauth/mobile/callback` send the headers in [Security](#security). |
| Mobile (`@openstatus/oncall-mobile`) | `apps/oncall-mobile/src/**/*.test.ts` + device drills | Unit: client registration once per install, `state` mismatch aborts sign-in, single-flight refresh, 401 retry once then wipe, `DeviceConfiguration` built per platform, notification-response routing, readiness copy, Sentry scrubbing removes `Authorization`. Physical drills (S1–S3, S5 evidence): two phones signed in as one user both ring; killed-app lock-screen ack; DND-on wake (iOS critical / time-sensitive, Android bypass); dashboard revoke → next call 401 → sign-in. |

### Commands

```sh
pnpm --filter @openstatus/db generate
pnpm --filter @openstatus/proto buf:ts:internal
pnpm --filter @openstatus/escalation test
node scripts/verify-test.mjs --filter=@openstatus/services
node scripts/verify-test.mjs --filter=@openstatus/workflows
node scripts/verify-test.mjs --filter=@openstatus/server
pnpm --filter @openstatus/oncall-mobile typecheck
pnpm verify
pnpm verify:full
```

---

## Milestones

```text
PR #3325 merged ─▶ M1 user/push target + escalation verb extensions ─▶ M2 device table, services, push lane (fake Expo)
                                                                     ─▶ M3 hidden OnCallMobileService ─▶ M4 app: sign-in, register, test page
M0 spikes + Apple / Firebase / EAS (day one) ───────────────────────────────────────────▶ M5 real page → lock-screen ack
                                                                                         ─▶ M6 DND proof + Responders tab ─▶ M7 dogfood
```

- **M1** is additive (no scope changes), so it can land any time after PR #3325.
- **M3** ships the hidden service only; publishing it under `packages/proto/api` is a separate decision after dogfood.
- **M5 evidence**: alert source → path with a `user` target → push wakes two physical phones of the same user → acknowledged from one notification → dashboard and app show actor, time and `mobile_notification`.
- **M6 evidence**: both platforms wake in DND at their approved level; a stale or revoked device shows Unknown / Unreachable.

---

## Pitfalls & Invariants

- **Device lifecycle = grant lifecycle**: never deliver to a device whose grant is revoked or expired or whose user left the workspace. Check at fan-out and again at send.
- **One OAuth client per install**: never ship a shared client id; `exchangeCode` would revoke the user's other phones. Keep `client_id` across sign-out.
- **App token power**: the app's grant holds `incidents:read incidents:write`, but the mobile grant restriction confines it to the hidden router. Every method added to `OnCallMobileService` widens what a stolen app token can do; review it as such. Never widen the app's scope string.
- **Hidden is not secret**: the endpoint is visible in the app's traffic. It relies on the mobile-grant check and the service-level scope check, never on obscurity.
- **No compatibility net yet**: `buf breaking` and `check:rpc` do not cover `packages/proto/internal`. Keep changes backward compatible with the oldest app build still above the minimum version, or raise the minimum version in `GetSession`.
- **`deviceConfiguration` is client-reported**: strict on write, tolerant on read. Never let an unparseable value fail a list, a push or readiness; it reads as Unknown.
- **SQLite rowid reuse**: `oncall_device` uses `AUTOINCREMENT`; the push handler re-checks `workspaceId` / `userId` against the payload.
- **At-least-once pushes**: one outbox row per device with a deterministic `dedupKey`, and a recorded roster per delivery. Never retry a multi-device batch as one unit. A timed-out send may still duplicate.
- **Token-scoped outcomes**: ticket and receipt outcomes apply only to the token they were issued for.
- **Lock-screen exposure**: pushes carry the title and a truncated message only. Templates interpolating `attributes.*` reach the lock screen; the path editor must say so.
- **Background ack needs a readable token while locked**: SecureStore `AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY`, never `WHEN_UNLOCKED` or `requireAuthentication`; single-flight refresh; the server's 30 s refresh grace covers races.
- **Expo `ok` ticket ≠ delivered**: the timeline says "accepted"; only receipts and `lastDeliveredAt` feed readiness.
- **Single migration**: all DB additions in one Drizzle migration (`pnpm check:migrations`).
- **Env isolation**: never assign `process.env` in workflows or server tests; inject the Expo client and config.

---

## Open Questions

- **Acknowledging a completed run (engine, PR #3325).** A path ending `notify → end` marks the run `completed` in the same transaction that enqueues its final deliveries, and those deliveries still go out. The paged responder then cannot acknowledge (`running` only) or resolve (`running`, `acknowledged` only) the page they were just woken for. This affects every channel, not just push. Proposed: acknowledge accepts `running | completed`, resolve accepts `running | acknowledged | completed`, with an engine test for notify → end → acknowledge. Until decided, the app shows a completed run's state and the timeline without the acknowledge / resolve buttons.

---

## Follow-Up Phases (out of scope for mobile v1)

- **Publish the mobile API**: move `oncall_mobile` to `packages/proto/api` (or fold it into the engine Phase D escalation service), bringing it under `buf breaking`, `check:rpc` and the OpenAPI docs.
- **Engine Phase C — schedules**: shifts, overrides and the real `ScheduleResolver`; `schedule` targets resolve to users and then to push. App: roster on the home screen, self-removal with a full-cover check (capability set B), and the Ana / Rui / Mei acceptance story.
- **Acknowledgement awareness**: normal-priority "acknowledged by X" push to successfully paged users other than the actor, plus a silent push that clears stale page notifications on their devices.
- **Early escalation on terminal failure**: a terminal delivery outcome wakes the run's pending wait (engine semantics change).
- **Token hardening**: sender-constrained tokens (DPoP, RFC 9449) with the key in the Secure Enclave / StrongBox, so a stolen token is useless off the phone; App Attest / Play Integrity at client registration and refresh; an email to the user when a new on-call device signs in.
- **Later**: voice wake-up fallback (beta), Slack acknowledge buttons, multiple workspaces per install, Android full-screen intent.
