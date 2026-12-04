# AGENTS.md — @openstatus/services

Routers validate input, call a verb, map errors. Lint holds the mechanics: a
scope check first in every exported verb, the group matching the folder,
`emitAudit` on a transaction, no `node:*` or logtape (the package stays
Edge-safe). `SCOPES.md` lists which verb requires what, and `pnpm check:scopes`
keeps it true.

## Shape of a verb

- **One file per verb** under `src/<entity>/` (`create.ts`, `update.ts`),
  re-exported from the entity's `index.ts`, with the signature
  `async function verbEntity(args: { ctx: ServiceContext; input: VerbInput })`.
- **A verb that probes or sends is a write**, whatever its name:
  `streamMonitorPreview` requires `monitors:write`. "Write" is any DB mutation
  or side-effecting external call.
- **One transaction per operation.** A read the write depends on (the row a
  merge starts from, a limit count) happens inside the same
  `withTransaction`. A caller that reads and then calls a verb, such as an
  agent tool's `run`, opens the transaction itself and passes
  `{ ...ctx, db: tx }` to both. Inside the block write through `tx`, never the
  default client.
- **Passing the client.** A helper that must run in the caller's transaction
  takes it first, named `tx`; otherwise `db`. An optional client is a `db?`
  field on the object parameter, never a bare trailing `db = defaultDb`.
- **Every read and write filters by `ctx.workspace.id`**, through the
  `getXInWorkspace` fetch-or-throw helpers in the entity's `internal.ts`.
- **Throw `ServiceError` subclasses** from `./errors`; routers convert them
  with `toTRPCError`.

## Audit log

`emitAudit(tx, ctx, entry)` is fail-closed: a failed audit insert rolls the
mutation back.

- Updates pass `before` (pre-mutation snapshot) and `after` (the `.returning()`
  row); creates only `after`, deletes only `before`.
- **Never put a secret in `metadata` or nest one.** Only top-level snapshot
  fields listed in `SECRET_FIELDS` (`src/audit/redact.ts`) are redacted. A new
  secret column goes in that list; `audit/__tests__/no-secrets.test.ts` then
  holds it.
- A new action is `{entity}.{verb}` in the union at
  `packages/db/src/schema/audit_logs/validation.ts`. An entity the dashboard
  can show also gets an `entityKinds` entry in
  `apps/dashboard/src/data/entity-refs.client.ts`, listing every `*Id` field,
  or diffs show raw ids.

## The checker ingest exception

`apps/workflows/src/checker/transition.ts` writes `monitor_status`, `incident`
and the outbox directly, in one atomic `db.batch()` that also carries the audit
insert. Do not "fix" it by routing it through a verb: `ServiceContext` would
load a workspace on every check. Every other job calls
`createMonitorIncident` or `autoResolveMonitorIncidents` as a `system` actor.

## Status-page visitors

`src/page-access` decides whether an anonymous visitor may see a gated page. A
verb reachable by visitors takes a `visitor` argument and calls
`requirePageAccess` (or `checkPageAccess` to degrade instead of throwing);
`null` is only for callers that already authorized the request inside their own
workspace. `src/public-status-page` holds the public reads, one verb per tRPC
procedure, without a `ServiceContext`. `get` and `getLight` empty the content
of a gated page rather than throwing, because a denied visitor still needs the
chrome.

## Tests

Suites live in `src/<entity>/__tests__/`, assert the audit side-effect with
`expectAuditRow(...)` from `packages/services/test/helpers.ts`, and carry a
`'rejects read-only actor'` case built with `makeApiKeyCtx(...)`.

**Audit rows outlive the entities they describe.** A suite that creates
entities on the committed db and deletes them in cleanup also calls
`clearAuditLogFor(...)`: SQLite recycles ids, so a later test's entity can land
on the orphan's id and inherit its actor. The failure surfaces in an unrelated
suite.

## Things that look fixable and are not

- **Query plans.** Turso exposes neither `EXPLAIN` nor `ANALYZE`. Verify a plan
  locally against `openstatus-dev.db`; in production the only signal is
  `rows_read`.
- **Uptime weights.** `impactUptimeWeight` (`major_outage` 1, `partial_outage`
  0.5, `degraded_performance` 0) has been changed and reverted before. Confirm
  with a maintainer before touching it.
- **Frozen uptime rows are the only copy.** `frozen_monitor_uptime` is written
  once, 48 hours after the month ends, and Tinybird drops the source after 76
  days: a wrong row stays wrong. Counts are never rewritten; a backfill only
  adds ranges to rows without them, under the same sum check as the freeze.
  The runbook is in `packages/tinybird/README.md`.
