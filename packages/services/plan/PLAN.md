# Plan: environment variables and secrets

## Motivation

A workspace stores named values once and references them as `{{KEY}}` in
monitor fields. The value is filled in when the check runs.

- A user asked for it, and it has been on the list for a long time.
- Terraform and CLI users keep one token or base URL in one place: rotating it
  changes no monitor and produces no monitor diff.
- Credentials leave the monitor row. Today a bearer token sits in plaintext in
  `monitor.headers`, is returned by the API and shown to every member.

What the research found (Checkly, Datadog, Grafana, New Relic, OneUptime,
Uptrends, Site24x7 and others, read from their docs):

- Everyone who has the feature has one account-level store, substitution at
  run time, and secrets that cannot be read back after saving.
- SaaS products mostly use `{{VAR}}`. Grafana's `${...}` has to be written
  `$${...}` in Terraform.
- Layered scopes (global, group, check), built-in helpers and vault
  integrations exist at Checkly and Datadog. They are left out here.
- Better Stack, Uptime Kuma and Pingdom have nothing comparable.

## Decisions (settled)

| Aspect | Decision | Rationale |
| --- | --- | --- |
| **Scope** | One store per workspace. No per-monitor or group layer, no precedence rules. | What nearly every competitor ships; layers can be added later without a migration of existing rows. |
| **Identity** | `key`, unique per workspace, immutable, `^[A-Za-z_][A-Za-z0-9_]{0,63}$`, case-sensitive. | Same shape as a playbook's `slug`: the key is the address in the API, in Terraform and in `{{KEY}}`. |
| **Secret** | A `secret` flag on the row. One-way (a secret never becomes plain again) and write-only: no API, tool or UI returns the value. | A flag is one table and one form. Matches Checkly and Datadog. |
| **Encryption at rest** | Secret values are encrypted with AES-256-GCM before the write. Plain values stay readable. | "Secret" is read literally by users, and adding encryption later means migrating live rows. |
| **Syntax** | `{{KEY}}`, optional spaces inside the braces. No helpers, no built-ins, no escaping. | Already the playbook syntax (`packages/db/src/schema/playbooks/variables.ts`); no clash with Terraform `${}` or YAML. |
| **Where it resolves** | Plain: monitor `url`, header values, `body`, OTel header values. Secret: header values, `body`, OTel header values only. | The resolved URL is stored in Tinybird, logs and notifications; request headers and bodies are not. Keeping secrets out of the URL means nothing has to be scrubbed. |
| **Unknown key** | The text stays as written (`{{KEY}}`), as in playbooks. The dashboard warns on the monitor. | No save-time validation is possible (see Terraform below), and an existing body that already contains `{{x}}` keeps working. |
| **Substitution point** | TypeScript, on the payload, just before dispatch. | The Go cloud checker has no database and stays a pure prober. Assertion parity is untouched. |
| **Private locations** | Resolved in `apps/private-location` (Go), which already builds the config from the database. Secrets are allowed. | The values go to the customer's own agent, on their own infrastructure. |
| **Scopes** | `monitors:read` to list, `monitors:write` to mutate. | A new entity joins an existing group (`docs/SCOPES.md`); the values only matter to monitors. |
| **Audit** | `environment_variable.create` / `update` / `delete`, `value` always redacted. | `SECRET_FIELDS` is per field, not per row; a change still lands in `changed_fields`. |
| **Webhook events** | None. | Same reasoning as `api_key`: credentials are not a resource integrations follow. |
| **Limit** | A constant, 100 per workspace, as `PLAYBOOK_MAX_CUSTOM` does. Not a plan limit. | Checkly does not gate it. See open questions. |
| **Transports** | Services, tRPC, ConnectRPC. No `/v1` REST route, no agent tool in v1. | `/v1` is legacy; "no tool returns a credential" makes a tool list-only, which can wait. |
| **Names** | `environment_variable` (table, audit entity), `environment-variable` (service folder), `createEnvironmentVariable`, `environmentVariable.create`, `EnvironmentVariableService.CreateEnvironmentVariable`, `Events.CreateEnvironmentVariable`. | One name through every layer, as `REVIEW.md` asks; `playbook` is the reference. |

Risks accepted on purpose:

- Anyone who can edit a monitor can point it at a server they control and
  receive a secret. Every competitor has this; OneUptime and New Relic say so
  in their docs. The docs page states it.
- Headers are sent again on a cross-host redirect, as they are today.
- A target that echoes a request header puts the value in the stored response.
  The existing response-log redaction covers the common header patterns only.
- Losing the encryption key makes stored secrets unreadable. Users enter them
  again.
- Encryption protects a leaked database token, a dump, a backup and the
  embedded replica file of `apps/workflows`. It does not protect against a
  compromised app server.
- A changed value reaches cloud checks within about a minute (the replica
  syncs every 60 s) and private agents within ten minutes (their config
  refresh).

---

## 1. Schema — `packages/db/src/schema/environment_variables/`

Modelled on `playbooks/playbook.ts`.

| Column | Type | Note |
| --- | --- | --- |
| `id` | integer, autoincrement | audit rows outlive the row, so an id is never reused |
| `workspace_id` | integer, FK, cascade | |
| `key` | text | unique index on (`workspace_id`, `key`) |
| `value` | text | plaintext, or the encrypted envelope when `secret` |
| `secret` | integer boolean, default false | |
| `created_by`, `updated_by` | integer, FK, set null | as on `playbook` |
| `created_at`, `updated_at` | timestamp | |

- `validation.ts`: key pattern, value 1 to 8192 characters.
- `constants.ts`: `ENVIRONMENT_VARIABLE_MAX = 100`.
- Export from `packages/db/src/schema/index.ts`.
- One migration: `pnpm --filter @openstatus/db generate`. `check:migrations`
  fails a branch that adds two.

## 2. Encryption — `packages/services/src/environment-variable/crypto.ts`

- **Key**: `SECRETS_ENCRYPTION_KEY`, 32 random bytes, base64
  (`openssl rand -base64 32`). A second variable,
  `SECRETS_ENCRYPTION_KEY_PREVIOUS`, is accepted for decryption only. The
  pairing mirrors `secret` / `previousSecret` on webhook endpoints.
- **Algorithm**: AES-256-GCM through Web Crypto, so the helper runs on Edge
  and Node. A fresh random 12-byte IV per write. The key is imported as
  non-extractable.
- **Envelope**: `v1.<keyId>.<iv>.<ciphertext+tag>`, base64url without padding.
  `keyId` is the first 8 hex characters of the key's SHA-256, so there is
  nothing to configure and a row says which key wrote it.
- **Binding**: the additional authenticated data is
  `environment_variable:<workspaceId>:<key>`. A ciphertext copied to another
  row or workspace fails to decrypt. The key is immutable, so the binding
  never has to be rewritten.
- **Unset key**: creating or updating a secret throws
  `InternalServiceError` (the pattern `run-check.ts` uses for `CRON_SECRET`).
  Plain variables work without a key. Nothing is ever stored in plaintext
  because the key is missing.
- **Rotation**: set the new key, move the old one to `_PREVIOUS`, run a
  one-off script that reads and rewrites every secret row, then drop
  `_PREVIOUS`.
- **Where the key is set**: `apps/server`, `apps/workflows`, the dashboard
  (through `packages/api/src/env.ts`) and `apps/private-location`. The Go
  cloud checker never has it.
- Self-hosting: add the variable, commented, to `.env.docker.example` and
  `.env.docker-lightweight.example`.

Go's `crypto/cipher` GCM uses the same layout (tag appended to the
ciphertext), so `apps/private-location` decrypts the envelope with the
standard library.

## 3. Services — `packages/services/src/environment-variable/`

Files as in `playbook/`: `create.ts`, `update.ts`, `delete.ts`, `list.ts`,
`schemas.ts`, `internal.ts`, `index.ts`, plus `crypto.ts` and `dispatch.ts`.
Add the `./environment-variable` export to `packages/services/package.json`.

| Verb | Scope | Behaviour |
| --- | --- | --- |
| `listEnvironmentVariables` | `monitors:read` | Every row; `value` is `null` when `secret`. |
| `getEnvironmentVariable` | `monitors:read` | By key; `null` when missing, as `getPlaybook`. |
| `createEnvironmentVariable` | `monitors:write` | Refuses a taken key (`ConflictError`) and the 101st row (`LimitExceededError`). Encrypts when `secret`. |
| `updateEnvironmentVariable` | `monitors:write` | New value, and `secret: true` to convert. `secret: false` on a secret row is a `ValidationError`. |
| `deleteEnvironmentVariable` | `monitors:write` | Allowed while monitors still reference the key. |

- `requireScope` first line, then `withTransaction`, then `emitAudit` with the
  rows as read and written.
- `dispatch.ts`: `loadVariablesForDispatch({ db, workspaceIds })`, the one
  function that decrypts. It takes a database handle and no `ctx`, like
  `monitor/dispatch.ts`, chunks the ids to stay under SQLite's variable
  limit, and returns plain and secret maps per workspace. A row that fails to
  decrypt is logged and treated as missing; the function never throws.

## 4. Audit, events, scopes

- `packages/db/src/schema/audit_logs/validation.ts`: the three actions and
  the entity type.
- `packages/services/src/audit/redact.ts`: `environment_variable: ["value"]`.
- `packages/services/src/audit/__tests__/no-secrets.test.ts`: a case.
- `docs/AUDIT_LOGS.md`: a row, `value` in the redacted column.
- `docs/EVENTS.md`: a row under "Audited entities without events",
  reason "credentials".
- `docs/SCOPES.md`: the two `monitors:*` description cells, the verb table
  and the RPC transport row.

## 5. Resolver — `packages/utils/src/variables.ts`

Pure, next to `buildCheckerPayload`.

- `resolveVariables(text, variables)`: replaces `{{KEY}}` by an own-key
  lookup, leaves an unknown key as written, builds a fresh regex per call.
  Same rules as `renderPlaybook`; the two stay separate files because the
  name patterns differ and the playbook one carries a preview hook.
- `resolveCheckerMonitor(monitor, { plain, secret })`: returns a
  `CheckerMonitor` with `url` resolved from `plain` only, and header values,
  `body` and OTel header values resolved from both.
- `variableNames(text)` and `hasVariable(text)` for the dashboard warning and
  the validators.
- Values are inserted as they are. A value with a quote breaks a JSON body;
  the docs say so.
- Not resolved: header names, assertion targets (they are stored with every
  result), `otelEndpoint`, `grpcService`.

## 6. Dispatch paths

Every caller resolves the monitor before it builds the payload.

| Path | File | Change |
| --- | --- | --- |
| Scheduled checks | `apps/workflows/src/cron/checker.ts` | Load variables for the workspaces whose monitors contain `{{`, before the first publish (the "nothing past this point may throw" block), and resolve in `buildTaskInputs`. |
| v1 run and trigger | `apps/server/src/libs/checker/utils.ts` | `getCheckerPayload` takes the resolved monitor. |
| RPC `TriggerMonitor` | `apps/server/src/routes/rpc/handlers/monitor/index.ts` | same |
| Dashboard trigger | `packages/api/src/router/checker.ts` (`triggerChecker`) | same |
| Dashboard Test button and the pre-save test | `packages/api/src/router/checker.ts` (`testHttp` and siblings), `packages/api/src/router/monitor.ts` | The procedures pass the workspace's variables in; the self-request check runs on the resolved URL. |
| First check from MCP and onboarding | `packages/services/src/monitor/run-check.ts`, `stream-monitor-preview.ts` | Resolve before `probeRegion`. |
| One-off `/v1/check/http` | unchanged | Not tied to a monitor; legacy. |
| Retries | unchanged | The Go checker reuses the request it was given. |

## 7. Validators

A URL that contains `{{` cannot be checked at save time: it is not a URL yet.

- `packages/services/src/monitor/url-safety.ts`: skip when `hasVariable(url)`.
- `packages/api/src/router/checker.ts`: the test input accepts a templated
  string next to `safeUrlSchema`.
- `packages/proto/api/openstatus/monitor/v1/http_monitor.proto`: drop
  `uri: true` on `url`. The service still rejects a URL that neither parses
  nor contains a placeholder, so nothing is lost. Not a wire-breaking change.
- Left strict on purpose: the `/v1` REST schemas, the onboarding form, the
  OTel endpoint, header names.

Private-address protection does not depend on the save-time check. The cloud
checker refuses non-public addresses on the address it dials, after DNS and
on every redirect hop (`apps/checker/checker/guard.go`).

## 8. Private locations — `apps/private-location` (Go)

- `internal/server/monitors.go`: one extra query for the workspace's
  variables when a monitor contains `{{`, then resolve the same fields before
  `toHTTPMonitor` and its siblings.
- A small resolver and an envelope decrypt in Go, reading
  `SECRETS_ENCRYPTION_KEY` and `SECRETS_ENCRYPTION_KEY_PREVIOUS`.
- A shared cases file read by both suites, as
  `packages/assertions/parity-cases.json` is: resolver cases and one
  encrypted envelope with its key.
- Not covered by `pnpm verify`: run `go test ./...` in `apps/private-location`.

## 9. tRPC and RPC

- `packages/api/src/router/environmentVariable.ts`: `list`, `create`,
  `update`, `delete`, with `track` metadata. Register in
  `packages/api/src/edge.ts`.
- `packages/analytics/src/events.ts`: `CreateEnvironmentVariable`,
  `UpdateEnvironmentVariable`, `DeleteEnvironmentVariable`.
- Proto: `packages/proto/api/openstatus/environment_variable/v1/`
  (`environment_variable.proto`, `service.proto`) with `List`, `Get`,
  `Create`, `Update`, `Delete`, addressed by `key` as playbooks are by `slug`.
  `value` is absent on a secret.
- Handlers: `apps/server/src/routes/rpc/handlers/environment-variable/`
  (`index.ts`, `converters.ts`, `errors.ts`, `__tests__`). Register in
  `rpc/router.ts`, add the service to `RPC_SERVICE_GROUP` as `monitors` and
  the three mutations to `RPC_EVENT_MAP`.
- Regenerate as the proto plan describes: `pnpm buf:lint`, `pnpm buf:ts`,
  `pnpm buf:openapi`, then sync `apps/server/static/openapi.yaml`.

## 10. Dashboard

- Page `/environment-variables`, in the "Monitor" sidebar group after
  Private Locations (`apps/dashboard/src/config/nav.ts`), plus the
  command-menu entry.
- One table: key, value (masked with a "Secret" badge when secret), updated,
  row actions. A sheet form with key, value and a "Secret" switch that locks
  once on. Modelled on `components/forms/playbook/` and
  `components/data-table/playbooks/`.
- Monitor form (`components/forms/monitor/form-general.tsx`): a line of help
  under URL, headers and body, and a warning that names the keys the
  workspace does not have, or a secret used in the URL.
- No autocomplete in v1. It needs a new primitive, which belongs in
  `@openstatus/ui`.

## 11. Terraform and CLI (external repositories)

- `openstatus_environment_variable`: `key` (forces replacement), `value`
  (sensitive), `secret`. The id is the key; import is by key.
- A secret's value is never read back, so the provider keeps what is in
  state and cannot see a change made elsewhere. Checkly's and Datadog's
  providers behave the same way.
- Monitors keep `{{KEY}}` as a literal string. HCL and YAML pass it through
  untouched; `${var.x}` in a header keeps working as before.
- Terraform has no dependency between a monitor that mentions `{{KEY}}` and
  the variable resource. That is why a monitor never requires the key to
  exist and a referenced key can be deleted.
- CLI: `{{KEY}}` in `openstatus.yaml` needs no change. Commands to manage
  variables can follow.

## 12. Docs

- `apps/web/src/content/pages/docs/reference/environment-variables.mdx` and
  its entry in `docs.config.ts`: syntax, where it resolves, what a secret is
  and is not, the redirect and exfiltration notes, propagation delay.
- `terraform.mdx`: the new resource and the `{{` versus `${` note.
- A changelog page.
- Self-hosting: how to generate `SECRETS_ENCRYPTION_KEY`.

## 13. Tests

| Suite | Cases |
| --- | --- |
| `crypto` | round trip; a tampered envelope fails; a different workspace or key fails; a row written with the previous key decrypts; an unset key refuses to encrypt |
| `variables` (utils) | known and unknown keys; spaces inside braces; `{{constructor}}` stays literal; a secret is not resolved in the URL; header names untouched |
| services | create, update, delete with `readAuditLog` and a redacted `value`; taken key; limit; secret cannot be unset; list returns `null` for a secret; `rejects read-only actor`; `rejects other-group key` |
| cron | a monitor with placeholders is published resolved; a row that fails to decrypt does not fail the dispatch; no query when no monitor contains `{{` |
| RPC | the playbook block mirrored: auth, not found, conflict, validation, other workspace |
| Go | resolver and decrypt against the shared cases; a private-location config with a resolved header |

Each suite uses its own workspace and cleans up by that workspace id, per the
root `AGENTS.md`.

## 14. Verification

1. `pnpm verify`.
2. `node scripts/verify-test.mjs --filter=@openstatus/services` and the
   `api`, `server`, `workflows` and `utils` filters.
3. `go test ./...` in `apps/private-location` and `apps/checker`.
4. By hand in the dashboard: create a plain and a secret variable, reference
   both in a header, press Test, confirm the secret is not shown anywhere
   after saving and the audit row shows `[redacted]`.

## Files touched

| Area | Files |
| --- | --- |
| Schema | `packages/db/src/schema/environment_variables/**`, `schema/index.ts`, one file in `packages/db/drizzle/`, `audit_logs/validation.ts` |
| Services | `packages/services/src/environment-variable/**`, `package.json`, `audit/redact.ts`, `audit/__tests__/no-secrets.test.ts`, `monitor/url-safety.ts`, `monitor/run-check.ts`, `monitor/stream-monitor-preview.ts` |
| Utils | `packages/utils/src/variables.ts`, `index.ts` |
| Dispatch | `apps/workflows/src/cron/checker.ts`, `apps/workflows/src/env.ts`, `apps/server/src/libs/checker/utils.ts`, `apps/server/src/env.ts` |
| tRPC | `packages/api/src/router/environmentVariable.ts`, `router/checker.ts`, `router/monitor.ts`, `edge.ts`, `env.ts` |
| RPC | `packages/proto/api/openstatus/environment_variable/v1/**`, `monitor/v1/http_monitor.proto`, `gen/**`, `apps/server/src/routes/rpc/handlers/environment-variable/**`, `rpc/router.ts`, `interceptors/scope.ts`, `interceptors/tracking.ts`, `apps/server/static/openapi.*` |
| Analytics | `packages/analytics/src/events.ts` |
| Dashboard | a page, a data table, a form and sheet, `config/nav.ts`, the command menu, `forms/monitor/form-general.tsx` |
| Go | `apps/private-location/internal/server/monitors.go`, a resolver and decrypt package, tests |
| Docs | `docs/SCOPES.md`, `docs/AUDIT_LOGS.md`, `docs/EVENTS.md`, the reference page, `terraform.mdx`, a changelog page, the two `.env.docker*.example` files |

## Explicitly out of scope

- Per-monitor or group variables and any precedence rule.
- A "locked" type, built-ins such as `{{$UUID}}`, helpers, filters, escaping.
- Response extraction and chained variables.
- External vaults and a KMS.
- Restricting a secret to named monitors.
- Secrets in the URL or in assertion targets, which would need scrubbing of
  stored results.
- Encrypting the existing credential columns (monitor headers, webhook
  secrets, notification config).
- Notification channels, the `{{` autocomplete and an agent tool: see "Later".

## Later

1. **Notification channels**: webhook URL and headers, ntfy, Opsgenie and
   PagerDuty tokens. Checkly does this; the resolver and loader are reused.
   The URL check has to run again on the resolved value.
2. **`{{` autocomplete** in the monitor form, as a primitive in
   `@openstatus/ui`, with "save as secret" from a typed value.
3. **`list_environment_variables`** agent tool returning keys and the secret
   flag only, so an agent that creates a monitor can reference them.
4. **A fingerprint on the API** so Terraform can detect a secret changed
   elsewhere.

## Open questions

1. **Limit.** A constant of 100 follows playbooks and is the least code. A
   plan limit (`environment-variables` in `packages/db/src/schema/plan/` and
   `LIMIT_KEYS`) is the alternative if this should differ per plan.
2. **Unknown key.** Leaving the text as written needs no checker change. The
   stricter choice, failing the check before the request is sent as Grafana
   does, needs a new payload field and a Go change.
3. **Where this file lives.** It follows `packages/proto/plan/PLAN.md`; the
   feature spans more than one package.

---

## Implementation checklist

One pull request per phase. Each leaves `pnpm verify` green and ships nothing
half-working: the store is inert until phase 2.

### Phase 1 — Store

- [ ] Schema, validation, constants, one migration.
- [ ] `crypto.ts` with its tests; `SECRETS_ENCRYPTION_KEY` declared in the
      three TypeScript env files.
- [ ] Service verbs with audit rows; `SECRET_FIELDS`, the no-secrets case.
- [ ] `docs/AUDIT_LOGS.md`, `docs/EVENTS.md`, `docs/SCOPES.md`.
- [ ] tRPC router, analytics events.
- [ ] Proto, codegen, OpenAPI sync, RPC handlers, scope and tracking maps.
- [ ] Dashboard page, table, form, nav and command-menu entries.

### Phase 2 — Resolution in cloud checks

- [ ] `packages/utils/src/variables.ts` with its tests.
- [ ] `loadVariablesForDispatch`.
- [ ] Cron wired before the first publish; confirm nothing after it can throw.
- [ ] Trigger, run, test and first-check paths.
- [ ] Validators relaxed; confirm no save path rewrites the URL through
      `new URL(...).href`.
- [ ] Confirm no Go log line or Tinybird column carries request headers or
      the request body.
- [ ] Monitor form help text and warning.

### Phase 3 — Private locations

- [ ] Shared cases file.
- [ ] Go resolver and decrypt with tests against it.
- [ ] `monitors.go` wired; key set on the deployment.

### Phase 4 — Release

- [ ] Encryption key set in production for server, workflows, dashboard and
      private-location.
- [ ] Reference page, Terraform page, changelog, self-hosting note.
- [ ] Terraform resource and CLI support in their repositories.

### Definition of done

- [ ] A secret's value appears in no API response, audit row, Tinybird row,
      log line or notification.
- [ ] Changing a variable changes the next run of every monitor that
      references it, without touching the monitor.
- [ ] A monitor that references no variable behaves exactly as before, and
      its dispatch issues no extra query.
- [ ] `pnpm verify` and both Go suites are green.
