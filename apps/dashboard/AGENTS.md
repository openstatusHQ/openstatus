# AGENTS.md — apps/dashboard

## Visual changes need a screenshot

A diff does not show rendering. If a change alters anything visible, shoot it
before reporting it done, and look at the PNGs:

```sh
node scripts/dev-stack.mjs up --warm /incidents/1   # only when nothing is running
node scripts/screenshot.mjs --app dashboard /incidents/1 --selector "[data-slot=timeline]"
```

The `screenshot` skill has the flags, users and fixtures; `DESIGN.md` says what
to judge against. Taste calls (spacing, hierarchy, whether something should
exist) go to a human, with the screenshot attached.

A change inside a kit (`src/components/common`, `content`) is compared, not
only looked at: `node scripts/kit-shots.mjs --label before` on the base,
`--label after` with the change, then `node scripts/screenshot-diff.mjs` on
the two folders. A new kit part needs a fixture in `src/fixtures`: fixed data,
no query and no clock, so two shots are identical.

## Runtime

tRPC is served on the Node.js runtime: several routers pull Node-only SDKs.
`@openstatus/services` itself stays Edge-safe.

## Anchor ids

Never rename the `id` of a shipped `FormCard` or `Section`: cross-links, ⌘K
entries and docs point at it (`/settings/general#team-members`). Grep
`apps/web/src/content` before touching one. `_` stands in for a monitor or
status-page id in shareable links (`/monitors/_/edit#retry-policy`); the
`%5F` routes pick the entity and keep the hash.

## Chat tool renderers

Reuse the dashboard's own primitives (`TableCell*`, `ResultTable`,
`ChangesTable`); do not build bespoke chrome for a tool result. Mapped entity
ids render as `EntityRef`: a new entity is one entry in `entityKinds`
(`src/data/entity-refs.client.ts`) plus one card in
`src/components/common/entity-ref/cards/`.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
