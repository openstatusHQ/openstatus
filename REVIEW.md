# REVIEW.md

Standards for reviewing a diff in this repo, by a person or an agent.
`AGENTS.md` is what an author needs while writing. This file holds what only a
reviewer can hold: judgement calls no tool can fail on.

A rule a tool could enforce does not belong here. It becomes a lint rule, a
ratchet metric or a `check:*` script; `/retro` proposes which.

## What not to report

`pnpm verify` is CI's `Check` job. Formatting, lint, types, tRPC naming and
tracking, scope, audit-log and event tables, agent tool lists, RPC maps, toolchain pins, the migration
count, design-token classes and escape hatches without a reason are held there. Do not repeat them in a review.

## Rules not covered by checks

Look for these by hand:

- An assertion change on one side of the Go / TypeScript boundary only.
- A join, transaction or integrity assumption across Turso and Tinybird.
- A primitive from `@openstatus/ui` forked into an app.
- A layout part (breadcrumb, nav actions, panel) that renders a query only a
  child page loads, without `useHydrated`: the server has the data and the
  first client render may not. `node scripts/check-hydration.mjs` looks for it.
- A test that loads a shared seeded workspace, or cleans a table without
  scoping to its own workspace id.
- A new resource whose names differ between layers (service verb, tRPC
  procedure, RPC method, agent tool, analytics event, audit action) where lint
  does not reach. `playbook` is the reference.

## Comment discipline

Default to no comments. Code and identifiers already say *what*. A comment
earns its place only when the *why* is not visible: a non-obvious invariant, a
workaround for a specific bug, a constraint imposed from outside the file, a
`// safe because …` above an unavoidable cast.

- 1 short line where possible, 3 lines max. Never multi-paragraph JSDoc.
- Flag: restatements of the code, the name of the caller, history ("added for
  X"), PR or task context. That belongs in the commit message.
- JSDoc on an exported symbol is fine when the signature alone is ambiguous —
  one sentence, not a tutorial.

## Type cast discipline

`as unknown as X`, `as never` and `as any` are sometimes unavoidable at
boundaries with external SDKs or at registry-style dispatch. The ratchet holds
that a `// safe because …` comment is present. Review holds the rest:

- **The cast is centralized in a named helper** whose name states the intent
  (`asUIMessages`, `renderToolDraft`). The same cast scattered across call
  sites is a missing helper.
- **The comment states a runtime guarantee**, and the guarantee is true. A
  reader must be able to check whether it still holds.
