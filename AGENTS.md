# AGENTS.md

Cross-cutting truth for openstatus. Package-scoped rules live in the nested
`AGENTS.md` files listed at the bottom. Setup and how-to-run belong in READMEs —
this file never restates them.

## Verify your change

```sh
pnpm verify        # oxfmt + oxlint + doc refs + lint-rule fixtures + scope tables + agent tool lists + RPC maps + blocks registry + ratchet + image compression + tsc. No database, seconds.
pnpm verify:full   # verify, then the affected tests on a throwaway database it starts and removes.
pnpm verify:test   # the affected tests against the database you already have running.
```

`pnpm verify` must be green before you hand work back — it is what CI's `Check`
job runs. `verify:full` needs nothing running and touches nothing on `:8080`;
pass a filter through `node scripts/verify-test.mjs --filter=@openstatus/services`.
For `verify:test`, start the local libSQL and seed it first; the steps are in
`apps/dashboard/README.md`.

## Toolchain

`devbox.json` pins exact node, bun, turso-cli and sqld versions; the CI
workflows pin the same node. Never float one back to `@latest` or
`v26.x` — `tsc` and test results differ by version, so a drifting pin makes
`pnpm verify` disagree with CI for reasons unrelated to your change.

## Architecture

- **`packages/services`** owns every workspace-scoped mutation. tRPC routers,
  Hono routes, MCP tools and jobs are thin adapters over it. Inline DB access in
  a router is a defect — see `packages/services/AGENTS.md`. Lint bans the db
  client and Drizzle outside the exemptions in `oxlint.config.ts`.
- **Turso (libSQL) holds application data**, through Drizzle in `packages/db`.
  **Tinybird holds monitoring time-series**, through `packages/tinybird`. The two
  are linked by id only: no cross-store transaction, no join across the boundary,
  no referential integrity.
- **Go is confined to the probing tier** (`apps/checker`, `apps/private-location`).
  Product logic stays in TypeScript. Assertion evaluation is duplicated across
  that boundary and must be changed on both sides in one PR; both suites run
  the shared cases in `packages/assertions/parity-cases.json`.
- **Shared UI comes from `@openstatus/ui`.** Do not fork a primitive into an app.

## One resource, one shape

A resource reads the same at every layer. `playbook` follows this table end to
end; copy it. Older routers still carry legacy names (tRPC `new` for create,
inline `z.object` inputs): leave them, and never copy them into new code. A plan
or spec that names things differently is wrong, not the table.

| Layer | Shape |
|---|---|
| Service verbs | `listX`, `getX`, `createX`, `updateX`, `deleteX`, with inputs `CreateXInput`, ... in `schemas.ts` |
| tRPC | procedures `list`, `get`, `create`, `update`, `delete`, taking the service input schema |
| RPC | `ListX`, `GetX`, `CreateX`, `UpdateX`, `DeleteX` on `XService`; handlers in `apps/server/src/routes/rpc/handlers/<x>/` (`index.ts`, `converters.ts`, `errors.ts`) |
| Agent tools | `list_x`, `get_x`, `create_x`, `update_x` in `packages/services/src/agent-tools/<x>.ts`; a write is `destructive: true` with an `approval` whose `verb` is the past participle shown on the card (`created`, `updated`, `scheduled`) |
| Analytics | `Events.CreateX` / `UpdateX` / `DeleteX`, named `x_created` / `x_updated` / `x_deleted`, `channel: "x"` |
| Audit | `x.create`, `x.update`, `x.delete` |

- **Create and update are separate at every layer.** A verb that does both
  (`save`, `upsert`, `set`) and its mirror (`clear`) are the usual drift.
  Other verbs are for real state changes (`resolve`, `acknowledge`, `notify`).
- **Analytics are server-side**: tRPC `.meta({ track: Events.CreateX })`, RPC an
  entry per mutating method in `RPC_EVENT_MAP`
  (`apps/server/src/routes/rpc/interceptors/tracking.ts`). A mutation with no
  event says so: `.meta({ track: false })` in tRPC, `RPC_UNTRACKED_METHODS` in
  RPC. `pnpm check:rpc` holds the RPC side against the protos.
- **Lint holds the tRPC rows**: a named input schema, no `new` / `save` /
  `upsert` / `set` / `clear` procedure, a `track` on every protected mutation.
  The legacy routers are counted in `tooling/ratchet/baseline.json` and may
  only shrink.
- **A new RPC service** also needs its group in `RPC_SERVICE_GROUP` (checked by
  `pnpm check:rpc`), and the proto regenerated: `buf:ts` and `buf:openapi` in
  `packages/proto`, then `openapi:json` in `apps/server`.
- **A new agent tool** also goes in the registry
  (`packages/services/src/agent-tools/index.ts`), the MCP registration
  (`apps/server/src/routes/mcp/tools/`), the `tools/list` test, the chat
  `toolRenderers` and `SCOPES.md`. `pnpm check:agent-tools` names what is
  left: the tool tables and counts in both `mcp-server.mdx` pages under
  `apps/web`, the tool list on the dashboard MCP page, and for a write tool
  the confirmation lists in `packages/services/src/agent-tools/prompt.ts` and
  the approval list in `apps/server/src/routes/slack/system-prompt.ts`.
- **A write tool with a long-text field** (a playbook's `content`) sets
  `approval.summarizeChange`, so Slack shows the changed lines instead of a
  truncated value, and gives the chat a `renderDraft` in `toolRenderers`.
- **Resources are keyed by integer id.** `playbook` is keyed by slug on purpose:
  its built-in slugs are addressable before a row exists. Do not copy that.
- **Dashboard**: a "Create x" button opens a sheet form, and delete sits in the
  row's `QuickActions` behind a typed confirmation.
- **One migration file per PR.** Regenerate rather than stack them.

## Tests

- CI gives every DB-touching package its own database (the matrix in
  `.github/workflows/test.yml`). Locally there is one shared libSQL, which is
  why `verify:test` runs the affected packages one at a time. Cross-package
  failures that vanish on a re-run of the single package are that sharing, not
  your change — confirm with `turbo run test --filter=@openstatus/services`.
- Suites mint their own workspace via `createTestWorkspace`
  (`packages/db/src/test/factories.ts`). Never load a shared seeded workspace,
  and never wipe a table globally — scope every cleanup to your own workspace id.
- The `external_service` suites are not workspace-scoped; an aborted run leaves
  rows that fail the *next* local run on a foreign key. Reseed to recover.
- The `test` turbo task is deliberately uncached — results depend on database
  state that is not in the input hash. Do not "fix" it.

## Comment discipline

Default to no comments. Code and identifiers already say *what*. Write a comment
only when the *why* is not visible: a non-obvious invariant, a workaround for a
specific bug, a constraint imposed from outside the file, a `// safe because …`
above an unavoidable cast.

- 1 short line where possible, 3 lines max. Never multi-paragraph JSDoc.
- Strip: restatements of the code, the name of the caller, history ("added for
  X"), PR or task context. That belongs in the commit message.
- JSDoc on an exported symbol is fine when the signature alone is ambiguous —
  one sentence, not a tutorial.

## Type cast discipline

`as unknown as X`, `as never` and `as any` are sometimes unavoidable at
boundaries with external SDKs or at registry-style dispatch. When you need one:

- **Centralize it in a named helper** whose name states the intent
  (`asUIMessages`, `renderToolDraft`). Do not scatter the same cast.
- **Comment the runtime guarantee** above the helper, so a future reader can
  check whether it still holds.
- A scattered `as never` is usually a missing helper.

## Escape hatches

A suppression says why, on the same line:

- `// oxlint-disable-next-line <rule> -- <reason>`
- `// @ts-expect-error <reason>`; never `@ts-ignore`
- a `// safe because …` comment in the six lines above `as never`, `as any` or
  `as unknown as` (tests are exempt)

## The ratchet

`pnpm check:ratchet` covers rules the codebase does not meet everywhere yet:
escape hatches without a reason, the lint rules in
`tooling/ratchet/oxlint.json` (the tRPC rows above, a query wrapped in a hook
under `src/hooks`, the React Compiler rules), and two rules inside the app kits, where the lint lock on
feature files does not reach: an arbitrary Tailwind value (`w-[137px]`), and a
dashboard kit part that no fixture in `apps/dashboard/src/fixtures` renders
(see `DESIGN.md`). In `apps/web` content it also holds brand casing, `>` in
click paths and links to competitors. `tooling/ratchet/baseline.json` holds the
legacy count per file; a file that is not listed is at zero, so new code is
held to the rule.

The baseline only goes down. Fix a violation and run
`pnpm check:ratchet --update`. Never raise a count or add a file by hand to get
a change through.

## Package context

- `DESIGN.md` — what good UI looks like: hierarchy, compound kits, tokens, motion, a11y
- `packages/services/AGENTS.md` — service verbs, audit log, scope enforcement
- `packages/ui/AGENTS.md` — stock shadcn vs. the published blocks registry
- `apps/dashboard/AGENTS.md` — Next.js runtimes, client boundary, UI verification
- `apps/server/AGENTS.md` — Hono API, API-key scopes
- `apps/status-page/AGENTS.md` — public surfaces and gated content
- `apps/workflows/AGENTS.md` — bundling constraints, native side-car
- `apps/external-status/AGENTS.md` — third-party status-page polling crons
- `apps/checker/AGENTS.md` — Go probing tier
- `apps/web/AGENTS.md` — marketing site, `.well-known`, search, content pages

`docs/adr/` is frozen background on *why* some of these decisions were made. It
is history, not current state; this file and its nested siblings are current
state. Do not add new ADRs.

<!-- polylane:start -->
## Investigating production with Polylane

[Polylane](https://polylane.com/?ref=github.onboarding-pr) is an AI production engineer: it watches deploys, telemetry, incidents, and the infrastructure this repository ships to, investigates problems as they happen, and proposes fixes as pull requests. It is connected to this repository and available to coding agents through the [Polylane MCP server](https://mcp.polylane.com/mcp).

- When a question involves production behaviour (an error, a spike, a deploy, a missing signal), query Polylane through its MCP tools before reasoning from the code alone.
- When debugging a failure, start from the incident or issue Polylane recorded: it carries the evidence an investigation already gathered.
- Polylane reviews pull requests in this repository against the live infrastructure. Read its review comment before merging changes that touch production paths.
<!-- polylane:end -->
