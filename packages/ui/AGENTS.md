# AGENTS.md — @openstatus/ui

Three directories under `src/components/`, three contracts. Getting the wrong
one is the most common mistake here.

| Directory | What it is | Who else sees it |
|---|---|---|
| `ui/` | Stock shadcn/ui primitives | Nobody — never shipped |
| `blocks/` | The openstatus shadcn registry (status page) | Every external consumer |
| `custom/` | openstatus-only components | Our apps only |

`blocks/README.md` documents the composition API and `REGISTRY.md` the publish
flow.

## Do not customize `ui/`

The registry ships none of these files: a block's `registryDependencies`
resolve to the **consumer's own** shadcn components. A block that depends on a
local tweak to `button.tsx` renders correctly here and incorrectly for everyone
who installs it, with no error anywhere.

When a primitive is not enough, in order: pass `className` (kits only), compose
a wrapper in `blocks/` or `custom/`, add a variant to the block that needs it.
Editing a `ui/` file is a last resort, only for a defect stock shadcn has too,
with a comment saying why (`input-group.tsx` is the precedent).

`custom/` holds the layout primitives locked files compose with (`Stack`,
`Grid`, `GridItem`, `Text`, `Icon`). Their props are enums and they take no `className`; a
new value is a change to the primitive. A spread or an options object can
carry a class past the lint. Do not use that as a way around it.

## `blocks/` is published

Anything here ends up on `openstatus.dev/r`, installed into codebases that are
not this one, most of them not on Next.js. Lint and `pnpm check:registry` hold
the imports and the registration. They cannot see these:

- **Routing, markdown and translation come in through slot props**
  (`renderEvent`, `renderMessage`, `asChild`) and `StatusBlocksI18nProvider`.
- **A new color token goes in `registry.json` `cssVars`**, or it is undefined
  for consumers.
- **Defaults render unconfigured.** Slots are optional, i18n falls back to
  English; the registry preview has no wiring.
- **The radius ratios stay out of `cssVars`.** Overwriting a consumer's
  `--radius-sm` would reshape their whole app. Installed blocks follow the
  host's scale.

## Radius

`globals.css` defines the scale as ratios of the themed `--radius`, because
stock shadcn's fixed-pixel subtraction collapses whole steps to 0 on the status
page. Prefer `rounded-lg` over `rounded-(--radius)`. `rounded-full` is only for
a chip that wraps a glyph (`StatusIcon`); a coloured status marker takes
`rounded-lg`, matching the bar it describes.

`dist/` and `public/r/` are build output of `pnpm registry:build`: change `src/`
and rebuild. Exports are path-based with no barrel; import the exact file
(`@openstatus/ui/components/ui/button`).
