# AGENTS.md

What no check can tell you. Everything a tool can fail on lives in lint, the
ratchet and the `check:*` scripts, and their messages say how to fix it.

## Verify your change

```sh
pnpm verify        # format, lint, every check:* script, the ratchet, tsc. No database, seconds.
pnpm verify:full   # verify, then the affected tests on a throwaway database it starts and removes.
pnpm verify:test   # the affected tests against the database you already have running.
```

`pnpm verify` is CI's `Check` job and must be green before you hand work back.
Pass a filter through `node scripts/verify-test.mjs --filter=@openstatus/services`.
Go is not covered: run `go test ./...` in `apps/checker` and
`apps/private-location`.

## Architecture

- **`packages/services` owns every workspace-scoped mutation.** tRPC routers,
  Hono routes, MCP tools and jobs are thin adapters over it. A mutation writes
  its audit row (`emitAudit`) and, where `docs/EVENTS.md` gives its entity an
  event family, its webhook event (`emitEvent`) on the same transaction.
- **Turso (libSQL) holds application data, Tinybird holds monitoring
  time-series.** They are linked by id only: no cross-store transaction, no
  join across the boundary, no referential integrity.
- **Go is confined to the probing tier** (`apps/checker`,
  `apps/private-location`). Assertion evaluation is duplicated across that
  boundary; change both sides in one PR and add a case to
  `packages/assertions/parity-cases.json`, which both suites run.
- **Shared UI comes from `@openstatus/ui`.** Do not fork a primitive into an app.

## Reference

Read the one for what you change. Where a check is named, it holds the file's
tables to the code, so a change to one side fails until the other follows.

- `docs/SCOPES.md` — every scope and what requires it (`pnpm check:scopes`)
- `docs/AUDIT_LOGS.md` — what a mutation records in the audit log, and what is
  redacted (`pnpm check:audit-logs`)
- `docs/EVENTS.md` — which mutations record a webhook event
  (`pnpm check:events`)
- `docs/OUTBOX.md` — how work leaves a mutation: kinds, handlers, fan-out,
  lanes, dead letters
- `docs/DRAFTS.md` — which verbs can be saved as a draft, who publishes one,
  and how to register a verb (`pnpm check:drafts`)
- `docs/DESIGN.md` — how UI should look and where its parts live
- `docs/adr/README.md` — why the architecture below is what it is. Frozen.

## Tests that share a database

Test files in a package run in parallel against one sqld.

- **sqld answers `SQLITE_BUSY` instead of queueing** a statement that arrives
  during a WAL checkpoint, or a deferred batch whose snapshot went stale.
  `defineTestConfig(import.meta.dirname, { database: true })` installs
  `packages/db/src/test/busy-retry.ts`, which retries `execute` and `batch` on
  the shared client. Do not wrap individual call sites.
- **SQLite reuses a rowid.** Most tables are not `AUTOINCREMENT`, so when the
  row with the highest id is deleted the next insert gets that id, and that
  insert may come from another file. Assert a row is gone, and clean up, by
  something only your suite wrote (a prefixed name, your workspace id), not by
  an id whose row a test already deleted.

## Package context

Read the one for the area you touch.

- `packages/ui/AGENTS.md` — stock shadcn vs. the published blocks registry
- `apps/server/AGENTS.md` — transport-level scopes, route config, MCP
- `apps/status-page/AGENTS.md` — gated content, caching, theming
- `apps/workflows/AGENTS.md`, `apps/external-status/AGENTS.md` — bundling, side-car, scheduler
- `apps/checker/AGENTS.md` — Go probing tier
- `apps/web/AGENTS.md` — marketing site, content pages

When a question is about production behaviour (an error, a spike, a deploy),
query the [Polylane](https://mcp.polylane.com/mcp) MCP tools before reasoning
from the code alone, and read its review comment before merging a change to a
production path.
