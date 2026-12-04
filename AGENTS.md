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
Go is not covered: `go test ./...` in `apps/checker`.

## Architecture

- **`packages/services` owns every workspace-scoped mutation.** tRPC routers,
  Hono routes, MCP tools and jobs are thin adapters over it.
- **Turso (libSQL) holds application data, Tinybird holds monitoring
  time-series.** They are linked by id only: no cross-store transaction, no
  join across the boundary, no referential integrity.
- **Go is confined to the probing tier** (`apps/checker`,
  `apps/private-location`). Assertion evaluation is duplicated across that
  boundary; change both sides in one PR and add a case to
  `packages/assertions/parity-cases.json`, which both suites run.
- **Shared UI comes from `@openstatus/ui`.** Do not fork a primitive into an app.

## One resource, one shape

A resource reads the same at every layer. `playbook` follows this table end to
end; copy it. Older routers carry legacy names: leave them, never copy them. A
plan or spec that names things differently is wrong, not the table.

| Layer | Shape |
|---|---|
| Service verbs | `listX`, `getX`, `createX`, `updateX`, `deleteX`, with inputs `CreateXInput`, ... in `schemas.ts` |
| tRPC | procedures `list`, `get`, `create`, `update`, `delete`, taking the service input schema |
| RPC | `ListX`, `GetX`, `CreateX`, `UpdateX`, `DeleteX` on `XService`; handlers in `apps/server/src/routes/rpc/handlers/<x>/` |
| Agent tools | `list_x`, `get_x`, `create_x`, `update_x` in `packages/services/src/agent-tools/<x>.ts`; a write is `destructive: true` with an `approval` whose `verb` is the past participle on the card (`created`) |
| Analytics | `Events.CreateX` / `UpdateX` / `DeleteX`, named `x_created` / `x_updated` / `x_deleted`, `channel: "x"`; server-side only |
| Audit | `x.create`, `x.update`, `x.delete` |

- **Create and update are separate at every layer.** Other verbs are for real
  state changes (`resolve`, `acknowledge`, `notify`).
- **Resources are keyed by integer id.** `playbook` is keyed by slug on purpose;
  do not copy that.
- **A write tool with a long-text field** sets `approval.summarizeChange` and
  gives the chat a `renderDraft` in `toolRenderers`.
- **Dashboard**: a "Create x" button opens a sheet form, and delete sits in the
  row's `QuickActions` behind a typed confirmation.
- A new RPC service or agent tool has more places to register than the table
  shows; `pnpm check:rpc` and `pnpm check:agent-tools` name each one.

## Tests

- Suites mint their own workspace via `createTestWorkspace`
  (`packages/db/src/test/factories.ts`). Never load a shared seeded workspace,
  and never wipe a table globally: scope every cleanup to your own workspace id.
- Locally every package shares one libSQL; CI gives each its own. A
  cross-package failure that vanishes when the package runs alone is that
  sharing, not your change.
- The `external_service` suites are not workspace-scoped; an aborted run leaves
  rows that fail the next local run on a foreign key. Reseed to recover.
- The `test` turbo task is deliberately uncached. Do not "fix" it.

## The ratchet

`tooling/ratchet/baseline.json` counts legacy violations per file; a file not
listed is at zero. It only goes down: fix a violation and run
`pnpm check:ratchet --update`. Never raise a count, add a file by hand, or
suppress a lint rule without a reason on the same line.

## Package context

Read the one for the area you touch.

- `REVIEW.md` — what a reviewer holds a diff to; read it to review, not to write
- `DESIGN.md` — what good UI looks like: hierarchy, kits, color, motion, a11y
- `packages/services/AGENTS.md` — verbs, transactions, audit log, visitor access
- `packages/ui/AGENTS.md` — stock shadcn vs. the published blocks registry
- `apps/dashboard/AGENTS.md` — screenshots, fixtures, anchors, chat renderers
- `apps/server/AGENTS.md` — transport-level scopes, route config, MCP
- `apps/status-page/AGENTS.md` — gated content, caching, theming
- `apps/workflows/AGENTS.md`, `apps/external-status/AGENTS.md` — bundling, side-car, scheduler
- `apps/checker/AGENTS.md` — Go probing tier
- `apps/web/AGENTS.md` — marketing site, content pages

When a question is about production behaviour (an error, a spike, a deploy),
query the [Polylane](https://mcp.polylane.com/mcp) MCP tools before reasoning
from the code alone, and read its review comment before merging a change to a
production path.
