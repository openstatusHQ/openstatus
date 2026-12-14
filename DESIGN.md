---
version: alpha
name: openstatus
description: >-
  Quiet, hairline-led design system for openstatus: a neutral monochrome
  palette, one loud level per page, a 0.625rem default radius that the
  marketing site and the status page zero out, and a data-viz ramp that never
  touches chrome. The YAML blocks are the normative token values; the prose
  explains how to apply them.
---

# DESIGN.md

How openstatus UI should look, feel and be built. `AGENTS.md` says where code
lives and what breaks; this file says what good looks like. Read both before
touching anything a user sees. Rules are short on purpose: the reason is the
rule, and the exception is in review.

Token sources: `packages/ui/src/globals.css` — light values at `:root`, dark
values at `.dark`. The marketing site and the status page override `--radius`
to `0`; every other app uses the file as-is.

## Principles

- **Hierarchy over decoration.** A page has one loud level and one quiet
  level. Authored content (a note, an update, a postmortem) is loud. State
  changes and system events are quiet. If everything is emphasized, nothing
  is.
- **Quiet by default.** Start from `text-muted-foreground` and lift only the
  word that matters to `text-foreground`. Borders, fills and color are earned.
- **Compose, don't invent.** A new screen is existing primitives in a new
  arrangement. A new primitive is a reviewed decision, not a side effect of a
  feature.
- **Unseen details compound.** Nobody notices a 160ms press or a
  dashed-underline hover on its own. Together they are why the product feels
  right.
- **Learnable by repetition.** The same shape on every incident, report and
  maintenance teaches the workflow without a tour. Consistency across pages
  beats a better idea on one page.

## Hierarchy and layout

- **Two row kinds, one rail.** A list of events has a compact sentence row
  (icon, muted sentence, time) and a card (avatar, header, body, optional
  footer, actions top-right). The rule for which: an authored message is a
  card, everything else is a row. The rail runs between every item, including
  card to card and composer to first item.
- **Sentences, not labels.** A row reads "Thibault marked Resolved", not
  "Status changed · Thibault". The actor and the lifted value carry the only
  emphasis.
- **Composer first, newest first.** On anything time-ordered the input sits
  on top and the latest item is directly below it. During an incident you want
  to know what just happened.
- **Content left, properties right.** Detail pages are a main column
  (header, composer, timeline, postmortem) and an aside of label/value
  properties. The aside is reference; it never competes with the timeline. A
  linked entity is one row with its actions behind a menu, not a card with a
  primary button.
- **Section title plus count.** `Activity 10`, `Updates 3`. The count is mono
  and muted.
- **Spacing.** Lists `gap-4`, cards `px-4`, inside a row `gap-2.5`, stacked
  compact rows pull up with a short rail. Pages cap at `max-w-6xl`. Padding
  is symmetric unless the asymmetry is explained in a comment.
- **Empty states** share one anatomy from the `EmptyState*` parts: icon
  (`EmptyStateMedia`), what belongs here (title), why it is empty (one
  sentence), then optionally one primary action and one escape hatch
  (`EmptyStateActions`). The wrapper picks the slot: `EmptyStateContainer`
  for a section, its `inline` prop for a single row inside a table or card,
  `DataTableEmpty` ghost rows for a table body on first run (via `DataTable
  emptyState`), `ChartEmpty` at the chart's own height so a resolving fetch
  never shifts the page. A filter that matches nothing is the table's own
  "No matches" row with a clear action. A short slot drops the sentence,
  never the icon. A table without its own `emptyState` falls back to a
  generic icon and sentence; a primary list always passes its own. Never a
  bare "No data", and never `100%`, `0 ms` or `N/A` for data that does not
  exist: use an em dash.
- **Inline editing.** Title and summary are borderless inputs that show their
  edge on hover and focus. Save on blur or explicit action; never on every
  keystroke.
- **Hover affordance** is a dashed, muted underline (`decoration-dashed
  decoration-muted-foreground/50 underline-offset-2`). Not a color change, not
  a chevron, not a dot.

Spacing is a 4px grid. Dashboard lists run `gap-4` and cards `px-4`; the
marketing site runs a tighter 12px rhythm (`px-3 py-2` for controls and cells,
`p-3` for containers, `px-3` for page gutters). Sections are `my-12` in
marketing prose, `gap-4` between stacked rows, and a page caps at `max-w-6xl`.

```yaml
spacing:
  xs: 0.25rem
  sm: 0.5rem
  md: 0.75rem
  lg: 1rem
  xl: 1.5rem
  2xl: 2rem
  3xl: 3rem
```

## Color

- Tokens only (`packages/ui/src/globals.css`); dark mode comes from them.
- Status color sits on the smallest element that can carry it: a `StatusDot`,
  the word in a sentence, the icon in a disc. Chrome stays neutral.
- Tinted chrome is one recipe: `border-{token}/20 bg-{token}/10 text-{token}`.
  Inside a sentence use `StatusBadge plain` (dot and mono text, no border).
  Bordered badges belong in cards and tables.
- Impact and status labels on the status page are colored text only.
- Contrast: 4.5:1 for text, 3:1 for icons, focus rings and borders that
  carry meaning. Muted text on a muted fill is the usual offender; check it in
  both themes.

The palette is neutral by design: every surface is pure gray (`oklch(… 0 0)`),
so the only color on a page is status. Light mode lifts the page off white with
`secondary`, `muted` and `accent` at the same value; dark mode does the same at
`26.9%`. Borders in dark mode are white at 10% alpha rather than a solid gray,
so they sit on any surface without a second token. The four status colors are
shared across modes; only `destructive` changes, because red needs more
lightness to stay legible on a dark background.

Dark mode reuses the same token names and swaps the values — it is not a second
token set. The YAML carries the light values; the table carries the swap.
`card` and `popover` are opaque surfaces that lift off `background` in dark
mode; in light mode they are the same white. `ring` is the focus color.

```yaml
colors:
  background: "oklch(1 0 0)"
  foreground: "oklch(0.145 0 0)"
  card: "oklch(1 0 0)"
  card-foreground: "oklch(0.145 0 0)"
  popover: "oklch(1 0 0)"
  popover-foreground: "oklch(0.145 0 0)"
  primary: "oklch(0.205 0 0)"
  primary-foreground: "oklch(0.985 0 0)"
  secondary: "oklch(0.97 0 0)"
  secondary-foreground: "oklch(0.205 0 0)"
  muted: "oklch(0.97 0 0)"
  muted-foreground: "oklch(0.556 0 0)"
  accent: "oklch(0.97 0 0)"
  accent-foreground: "oklch(0.205 0 0)"
  destructive: "oklch(0.577 0.245 27.325)"
  border: "oklch(0.922 0 0)"
  input: "oklch(0.922 0 0)"
  ring: "oklch(0.708 0 0)"
  success: "oklch(0.72 0.19 150)"
  warning: "oklch(0.77 0.16 70)"
  info: "oklch(0.62 0.19 260)"
```

| Token | Light | Dark |
|---|---|---|
| `background` | `oklch(1 0 0)` | `oklch(0.145 0 0)` |
| `foreground` | `oklch(0.145 0 0)` | `oklch(0.985 0 0)` |
| `card` | `oklch(1 0 0)` | `oklch(0.205 0 0)` |
| `card-foreground` | `oklch(0.145 0 0)` | `oklch(0.985 0 0)` |
| `popover` | `oklch(1 0 0)` | `oklch(0.205 0 0)` |
| `popover-foreground` | `oklch(0.145 0 0)` | `oklch(0.985 0 0)` |
| `primary` | `oklch(0.205 0 0)` | `oklch(0.922 0 0)` |
| `primary-foreground` | `oklch(0.985 0 0)` | `oklch(0.205 0 0)` |
| `secondary` | `oklch(0.97 0 0)` | `oklch(0.269 0 0)` |
| `secondary-foreground` | `oklch(0.205 0 0)` | `oklch(0.985 0 0)` |
| `muted` | `oklch(0.97 0 0)` | `oklch(0.269 0 0)` |
| `muted-foreground` | `oklch(0.556 0 0)` | `oklch(0.708 0 0)` |
| `accent` | `oklch(0.97 0 0)` | `oklch(0.269 0 0)` |
| `accent-foreground` | `oklch(0.205 0 0)` | `oklch(0.985 0 0)` |
| `destructive` | `oklch(0.577 0.245 27.325)` | `oklch(0.704 0.191 22.216)` |
| `border` | `oklch(0.922 0 0)` | `oklch(1 0 0 / 10%)` |
| `input` | `oklch(0.922 0 0)` | `oklch(1 0 0 / 15%)` |
| `ring` | `oklch(0.708 0 0)` | `oklch(0.556 0 0)` |
| `success` | `oklch(0.72 0.19 150)` | `oklch(0.72 0.19 150)` |
| `warning` | `oklch(0.77 0.16 70)` | `oklch(0.77 0.16 70)` |
| `info` | `oklch(0.62 0.19 260)` | `oklch(0.62 0.19 260)` |

The same file also defines ramps that are data encodings, not chrome:
`chart-1…5` (series), `sidebar-*` (the navigation surface and its states),
`activity-*` (the red failure ramp and the neutral planned ramp) and
`rainbow-1…17` (region identity on the public monitors). They never color text
or a page surface, and they are referenced from `globals.css` rather than
duplicated here.

## Typography

- Sans for prose, labels and buttons. Mono for values: ids, counts, dates,
  durations, statuses, anything a user might copy or compare.
- `tabular-nums` on any number that updates in place so columns do not jitter.
- No font sizes beyond the scale. Hierarchy comes from weight and color
  before size: `font-medium text-foreground` for the lifted word, size only
  for the page title.
- Relative time in the row (`2d ago`), absolute time with timezone in a hover
  card, both from `HoverCardTimestamp`.
- Wrapped sentences are allowed. Icons top-align (`items-start`) so a two-line
  row still reads.
- Sentence case everywhere.

Inter carries prose, labels and buttons; CommitMono carries values. Both are
loaded through `next/font`, so the family names in tokens are the logical names,
not a CDN string. The scale is Tailwind's: nothing below `0.75rem`, nothing
above `2.25rem` except a marketing hero. Weight and color do the lifting.

```yaml
typography:
  body:
    fontFamily: Inter
    fontSize: 1rem
    fontWeight: 400
    lineHeight: 1.5
  body-sm:
    fontFamily: Inter
    fontSize: 0.875rem
    fontWeight: 400
    lineHeight: 1.25rem
  label:
    fontFamily: Inter
    fontSize: 0.75rem
    fontWeight: 500
    lineHeight: 1rem
  eyebrow:
    fontFamily: Inter
    fontSize: 0.75rem
    fontWeight: 400
    lineHeight: 1rem
    letterSpacing: 0.1em
  page-title:
    fontFamily: Inter
    fontSize: 2.25rem
    fontWeight: 600
    lineHeight: 1.1
    letterSpacing: -0.02em
  section-title:
    fontFamily: Inter
    fontSize: 1.5rem
    fontWeight: 600
    lineHeight: 1.25
    letterSpacing: -0.01em
  mono-value:
    fontFamily: CommitMono
    fontSize: 0.875rem
    fontWeight: 400
    lineHeight: 1.25rem
    fontFeature: '"tnum" 1'
```

## Radius

One themed `--radius` drives the whole scale; the steps are ratios of it, not
subtractions, so a small radius never collapses a step to 0 by accident
(`packages/ui/src/globals.css`). The file sets `--radius: 0.625rem`; the
marketing site and the status page override it to `0`, which squares every step,
including `rounded-full`. The bare `rounded` utility is `0.4 × --radius`
(`0.25rem` at the default). Prefer `rounded-lg` (the full `--radius`);
`rounded-full` only wraps a glyph.

```yaml
rounded:
  base: 0.25rem
  xs: 0.125rem
  sm: 0.375rem
  md: 0.5rem
  lg: 0.625rem
  xl: 0.875rem
  none: 0rem
```

## Motion

CSS transitions only.

- **Ask first whether it should move.** Something seen a hundred times a day
  (command menu, keyboard shortcuts, list navigation) does not animate.
  Hover and press get feedback, not motion. Modals, drawers and toasts get a
  standard transition. Only rare moments may delight.
- **Durations.** Press feedback 100–160ms. Tooltips 125–200ms. Dropdowns and
  selects 150–250ms. Modals and drawers 200–300ms. Nothing in the UI over
  300ms.
- **Easing.** `ease-out` for anything entering or leaving. `ease-in-out` for
  movement on screen. `ease` for color and hover.
- Prefer transitioning `transform` and `opacity`; they do not trigger layout.
- **Press feedback** on pressables we own (kit parts, blocks, custom):
  `active:scale-[0.97]` with the press duration above, on press rather than
  release. The stock `ui/button` stays untouched; add it through a wrapper
  class, not by editing `ui/`.
- **Never enter from `scale(0)`.** Start at 0.95 or higher with opacity.
- **Popovers scale from their trigger**
  (`origin-(--radix-popover-content-transform-origin)`). Modals stay centered.
- **Second tooltip opens instantly.** The delay guards the first hover only.
- **`motion-reduce:`** on every transition that moves or scales. Fades may
  stay.
- `@starting-style` for enter animations when support allows, the
  `data-mounted` pattern otherwise. No `useEffect` just to animate.

The token durations below are the defaults; a step may pick the shorter end of
its band. Nothing exceeds `300ms`.

```yaml
motion:
  press:
    duration: 140ms
    timingFunction: ease-out
  hover:
    duration: 150ms
    timingFunction: ease
  tooltip:
    duration: 160ms
    timingFunction: ease-out
  overlay:
    duration: 250ms
    timingFunction: ease-out
```

## Components

### Where things live

| Layer | Path | Rule |
|---|---|---|
| shadcn primitives | `packages/ui/src/components/ui/` | Stock. Edited only as a documented last resort, see `packages/ui/AGENTS.md`. |
| Public blocks | `packages/ui/src/components/blocks/` | Published registry. Imports nothing from an app; apps import them freely. |
| Shared custom | `packages/ui/src/components/custom/` | Ours, used by more than one app. |
| App kits | `apps/*/src/components/content/`, `common/`, `ui/`; `apps/web/src/content/mdx-components/` | Compound kits a whole app composes from. |
| Feature rows | `apps/*/src/components/<feature>/` | What a feature renders with the kits. |
| Routes | `apps/*/src/app/` | Pages and layouts, composed from the kits. |

The first four rows are **kits**: raw HTML tags, `className` and `cn` / `cva`
live there. Feature rows and routes are **locked**: they compose components and
pass no `className` or `style`. Layout in a locked file comes from `Stack`,
`Grid`, `Text` and `Icon` in `@openstatus/ui/components/custom`, whose props
are enums from the token scale. The kit list is closed; adding a folder to it
is a change to `oxlint.config.ts`.

Reach for an existing part first. A new kit part is for a visual no part has,
and in the dashboard it comes with a fixture, served at `/kit/<name>`.

A repeated visual is a new part in a kit, never a copied class stack. A
feature-specific row (an incident event, a report update) lives in the feature
folder and imports the kit; it does not add exports to the kit.

### Compound components

One kit per concept, small export list, every part a plain element wrapper:

```tsx
export function TimelineItem({ children, className, ...props }: React.ComponentProps<"li">) {
  return (
    <li data-slot="timeline-item" className={cn("relative grid …", className)} {...props}>
      {children}
    </li>
  );
}
```

- Props are `React.ComponentProps<"tag">` plus the few the part owns. Spread
  the rest, merge `className` with `cn`, always set `data-slot`.
- Parent context is expressed in CSS, not props:
  `in-data-[slot=timeline-card]:text-foreground` lets an actor render muted in a
  row and bold in a card without a `variant` prop.
- State is expressed through attributes the browser already sets:
  `aria-pressed:`, `data-[state=open]:`, `aria-invalid:`, `disabled:`. Style
  the attribute, never a parallel boolean class.
- Keep the kit at the number of exports it needs. `Timeline` has eleven. If
  a feature needs a twelfth, first ask whether it is a row in the feature file.
- Children, not render props, for layout. Slot props (`renderMessage`,
  `asChild`) only where a block must stay free of app dependencies.

### Data attributes

A part publishes what it is as attributes, and CSS reads them. A ternary in
`className` is the last choice, not the first.

```tsx
<Button
  data-slot="button-limited"
  data-limited={limited}
  className={cn("data-[limited=true]:opacity-80", className)}
/>
```

- `data-slot` names the part: `<kit>-<part>` in kebab case, the root is the
  kit name alone (`timeline`, `timeline-item`). It is unique across kits and a
  contract: parent-context styles and screenshot selectors read it, so a rename
  is a search across the repo.
- `data-variant` and `data-size` mirror the part's `cva` axes, with the same
  values. `cva` styles the part itself; the attribute is for everything else:
  a child (`group-data-[variant=completed]:bg-success`), a descendant
  (`in-data-[size=lg]:min-h-96`), a parent (`has-data-[variant=…]:`).
- A domain flag gets its own attribute, named for the state and not the look:
  `data-limited`, `data-empty`, `data-locked`, `data-dragging`. Not
  `data-faded`.
- Match the value: `data-[limited=true]:`. React renders a `false` boolean as
  `data-limited="false"`, which the bare `data-limited:` variant still matches.
- An attribute the browser or Radix already sets wins over a custom one:
  `aria-pressed`, `aria-invalid`, `disabled`, `data-state`, `data-disabled`.
  Never duplicate one of those as `data-*`.
- No new prop to pass a parent's state down to a part for styling. Set the
  attribute on the parent and read it from the child.

### Variants

- `cva` for the visual axes of a part, `VariantProps` for the type. Status
  variants are `default | success | warning | destructive | info`, pinned with
  `satisfies Record<StatusVariant, string>` so a missing one fails typecheck.
- Inside a kit, `className` is for layout (margin, width, grid placement). It
  is not for restyling a part's colors or type; add a variant instead. A
  locked file passes no `className` at all.
- Prefer a boolean switch (`dot`, `plain`) over a new variant when it only
  removes chrome.
- `size-*` when width equals height. `truncate` plus `min-w-0` on the flex
  child.

### Primitives

When a shadcn primitive is not enough, in a kit, in order: pass `className`,
wrap it in a kit part, add a variant to the wrapper. A locked file skips the
first step: it gets a prop, a part or a layout primitive. Editing `ui/` is a last resort with a
comment saying why.

The component tokens point at the light group; dark mode swaps the group, not
the component. `rounded.none` is the marketing and status-page value; a
dashboard kit inherits the themed scale instead.

```yaml
components:
  button:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.primary-foreground}"
    rounded: "{rounded.none}"
  button-secondary:
    backgroundColor: "{colors.secondary}"
    textColor: "{colors.secondary-foreground}"
    rounded: "{rounded.none}"
  button-outline:
    backgroundColor: "{colors.background}"
    textColor: "{colors.foreground}"
    rounded: "{rounded.none}"
  card:
    backgroundColor: "{colors.card}"
    textColor: "{colors.card-foreground}"
    rounded: "{rounded.none}"
  popover:
    backgroundColor: "{colors.popover}"
    textColor: "{colors.popover-foreground}"
    rounded: "{rounded.none}"
  input:
    backgroundColor: "{colors.background}"
    textColor: "{colors.foreground}"
    rounded: "{rounded.none}"
  divider:
    backgroundColor: "{colors.border}"
  input-edge:
    backgroundColor: "{colors.input}"
  focus-ring:
    backgroundColor: "{colors.ring}"
  menu-item:
    backgroundColor: "{colors.accent}"
    textColor: "{colors.accent-foreground}"
    rounded: "{rounded.none}"
  muted-surface:
    backgroundColor: "{colors.muted}"
  status-badge:
    backgroundColor: "{colors.background}"
    textColor: "{colors.muted-foreground}"
    rounded: "{rounded.none}"
  status-dot-success:
    backgroundColor: "{colors.success}"
    rounded: "{rounded.lg}"
  status-dot-destructive:
    backgroundColor: "{colors.destructive}"
    rounded: "{rounded.lg}"
  status-dot-warning:
    backgroundColor: "{colors.warning}"
    rounded: "{rounded.lg}"
  status-dot-info:
    backgroundColor: "{colors.info}"
    rounded: "{rounded.lg}"
```

## Interaction and accessibility

- **Native elements.** A `button` acts, a link navigates.
- **Every icon-only control has a label**: `aria-label` plus a tooltip that
  shows the same text and the shortcut if there is one. Decorative glyphs
  (`StatusDot`, rail icons) are `aria-hidden`.
- **Focus is visible.** Never remove the `focus-visible` ring; override it
  with the token ring if a layout needs it. Keep focus inside overlays and
  return it to the trigger on close. The shadcn primitives already do this; a
  custom popover must too.
- **Overlays have a title.** Dialog, Sheet, Drawer always get a title;
  `sr-only` when the design hides it.
- **Forms.** Every control has a connected label. Placeholder text is not a
  label. Validation sets `aria-invalid` on the control and `data-invalid` on
  the field. Errors read next to the field, not only in a toast.
- **Keyboard.** `⌘↵` submits a composer, `Escape` leaves it, a single letter
  toggles a mode (`E` for preview). Shortcuts ignore key repeat, ignore
  typing inside inputs, textareas and open overlays, and show in the tooltip.
- **Targets.** 24×24px minimum on desktop, 44×44px where touch is likely.
  Pad the hit area, not the icon.
- **Loading.** `Skeleton` for layouts, `Spinner` with `disabled` on a button.
  No `isLoading` prop on a primitive; compose it.
- **Destructive actions confirm** with a dialog that names the thing being
  removed. The last item in a required list cannot be deleted; hide the
  action rather than erroring.
- **Toasts** carry an error the user can act on. A failed background call is
  never silent.

## Responsive and mobile

- Mobile first. Breakpoints follow the content, not devices. `sm:` for two
  columns, `md:` for the full layout. A four-column grid steps through two.
- No horizontal page scroll at 320px. Tables overflow in their own scroller
  (`overscroll-behavior: contain`); pages never do.
- `hover:` styles apply only where hover exists. Tailwind v4 compiles `hover:`
  to `(hover: hover)`; do not reintroduce ungated hover with raw CSS. Touch
  users get `:active` feedback instead.
- `touch-action: manipulation` on tappable elements removes the double-tap
  delay. `-webkit-tap-highlight-color: transparent` globally, then every
  tappable has its own `:active` state.
- Inputs are 16px on touch so iOS does not zoom. Never disable zoom.
- `100dvh` for app shells, drawers and bottom-pinned UI; `100svh` for heroes.
  Fixed bars pad with `env(safe-area-inset-*)` and the viewport meta sets
  `viewport-fit=cover`.
- Swap structure with `useIsMobile` only when CSS cannot: Dialog becomes
  Drawer, a row of actions becomes a menu. Everything else is a breakpoint.
- Gate on capability (`(pointer: coarse)`, `(hover: hover)`), never on the
  user agent.
- Test on a phone, not only in the emulator. Sticky hover, the keyboard and
  safe areas do not reproduce.

## HTML

- Semantic first: `ol` for ordered timelines, `time` with `dateTime` for
  every timestamp, `header`/`section`/`aside` where the page has those parts,
  one `h1`, headings in order.
- Interactive inside interactive is a bug: no button in a link, no link in a
  button. A card that is clickable has one link, overlaid, and the rest is
  inert to the click.
- Images declare `width` and `height` or `fill`; no layout shift on load.
- `color-scheme: light dark` on the root; `theme-color` once per scheme.
- No manual `z-index` on overlays; the primitives own the stack.
- `inert` on background content while an overlay is open comes from the
  primitive. Do not reimplement focus trapping.

## Worst cases

Before calling a view done, render it with:

- a 255-character title, an email with no break opportunity, a one-letter
  name, a name with emoji
- no avatar, no author (legacy rows), no description
- 0, 1 and 1,000 items; a count of 1 that must not say "1 updates"
- 320px wide, the widest layout, 200% zoom
- both themes

Flex failures look like squished avatars (`shrink-0`), text that overflows
instead of wrapping (`min-w-0`), actions pushed off-screen, badges on two
lines, and a last row clipped mid-glyph.

## Verify by looking

An agent cannot judge rendering from a diff. For any visible change, shoot the
element (not the viewport) with `scripts/screenshot.mjs` and compare it with
the previous state; the `screenshot` skill has the flags. Feedback goes back
the same way: a screenshot with the problem boxed and one sentence. A change
inside a dashboard kit is diffed against its fixtures (`node scripts/kit-shots.mjs`
before and after, then `node scripts/screenshot-diff.mjs`); CI runs the same comparison and fails until the
pull request carries the `ui-change` label, which says a person looked at it.
