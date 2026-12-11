# AGENTS.md — apps/web

## Content pages

Content pages are MDX prose built from the existing components (`Grid`,
`Details`, …). Reach for those before inventing a layout.
`content-lint.test.ts` holds the structural rules; `/kitchen-sink` renders
every component once so drift is visible.

A dashboard location is a link, not just a bold path:
`[**Developers > API Keys**](https://app.openstatus.dev/developers/api-keys)`.
For a monitor or status page, put `_` where the id goes
(`https://app.openstatus.dev/status-pages/_/edit#custom-domain`). Anchors are
the `id`s on the dashboard's `FormCard`s and `Section`s. Self-hosting docs
keep plain bold paths.

The home and product pages follow one section pattern: an `h2` outside the
grid, a text cell with two sentences and a short list of internal links, and
one `<Demo type="…" />` in the other cell of a `<Grid variant="borderless">`.
Inside a `<Timeline>` the `Eyebrow` and `h2` move into the text cell, which
comes first.

- A new demo is a new key in `mdx-components/demo/index.tsx`. Demos nest the
  parts in `demo/cell.tsx`, `demo/slack.tsx`, `demo/status-blocks.tsx` and
  `demo/subscribe.tsx`; a repeated visual is a new part there, never a
  `title`/`items` prop or a copied class stack.
- Every demo tells the same story: its numbers and timestamps come from
  `data/demo-data.ts` (`auditRow()`), and so do the numbers in the `<SrOnly>`
  text beside it.
- A CTA row is `<Actions source="…">`, which appends the tracking `ref`; never
  hand-write `?ref=`.

## Spacing and type

Prose runs at `text-base` with headings near body size; hierarchy comes from
weight and contrast (`text-foreground` on headings and `strong`), not size.
One 12px rhythm: controls and cells are `px-3 py-2`, containers `p-3`, page
gutters `px-3`. `--radius` is 0 here, so a `rounded-*` class is dead code.
Tile grids drawn with `bg-border` + `gap-px` also carry `bg-clip-padding`, or
the outer border reads heavier in dark mode.

## Images

Images that ship in content are 16:9: shoot them with
`node scripts/screenshot.mjs --app web <path> --aspect 16:9 --device desktop`.
An inline image that is wide or tall on purpose takes `className="img-fit"`
and its real `width`/`height`. Dark mode gets a `.dark` sibling file.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
