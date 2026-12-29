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
- **One raised card on a muted shell.** The nav sits on `--shell`; the page is
  a card on `--background` with a 1px ring and a soft shadow. Depth comes from
  that one step: dark mode keeps the shell darker than the card, and nothing
  else borrows the shell color. From `md` up the card is pinned and
  `AppPageMain` scrolls inside it; below, the card is full-bleed and the
  document scrolls. What stays put under a scroller, like the chat's composer,
  sits below it from `md` up, not sticky inside it: it would cover the
  scrollbar.
- **Toggles never move.** The nav toggle and the right panel's toggle keep the
  same x and y open, closed and inside their phone sheets. A control that
  opens something is also where you close it. There is no
  `SidebarRail`: its straight hover line crosses the card's rounded corners.
- **Title actions on phones.** Text actions wrap under the title. A lone icon
  action stays beside it (a rule in `globals.css`).
- **One name per view in the chrome.** Where a page has tabs, the breadcrumb
  ends at the entity ("Monitors > API") or the section ("Settings") and the
  tabs name the view. The breadcrumb carries a tab only on a detail route
  below it, as the way back to the list.
- **Icons stay in the nav.** The breadcrumb and the tabs are text only: the
  sidebar already carries one icon per destination.
- **Current is a muted fill.** The current nav row and the current tab share
  one mark: `bg-sidebar-accent` at full text strength, the same colour on
  both surfaces. Everything else in both is
  `text-muted-foreground` until hovered. The icon-only nav follows the same rule.
- **Sheets float.** The nav sheet, the panel sheet and every form sheet keep
  the card's inset to the viewport (`--shell-inset`), with the card's radius
  and `--shell-sheet-shadow`. `AppSheetContent` is that sheet: build every
  sheet on it and do not restyle a sheet's edge per component. Below `md` the
  page is full-bleed, so a toggle sits 8px further in inside its sheet than
  in the header.
- **A stock part is restyled in a wrapper, not in `globals.css`.** When a
  shadcn part needs another look, wrap it in a kit part that passes the
  classes (`AppSheetContent`, `InlineSelectItem`, `Card` in
  `components/common/card`), and use that
  part everywhere. `globals.css` holds tokens, and rules CSS alone can write:
  a `:has()` on server state, a counter, a mask. One exception: the phone nav
  sheet, because the stock sidebar passes no class to it.
- **Content is centered.** `SectionGroup` caps the column and centers it in
  the space the panel leaves. Breadcrumb and tabs stay at the card's left edge.
- **Content left, properties right.** A page has at most one right panel,
  `AppPanel`. Each view (`incident`, `monitor`, ...) remembers in its own
  cookie whether its panel is open, and `APP_PANEL_VIEWS` holds its default:
  open where the panel is the entity's properties, closed where it is
  reference (monitor, status page, chat). A new view is a new entry there.
  It docks from `xl` up and is a sheet, closed on load, below that.
  A linked entity is one row with its actions behind a menu, not a card with
  a primary button.
- **Properties are defined once, rendered twice.** `PropertiesPanel` draws
  them as rows in the panel; `PropertiesInline` draws the same definition as
  one line under the title while the panel is not docked. Do not repeat them
  in a third place. Both renders are mounted at once, so mutations, drafts
  and dialogs live above the definition. At rest the line is text, muted
  label and mono value, with status dots as its only color and no borders. A
  pair you can act on behaves as its panel row does: the same muted fill on
  hover and while open (not the dashed underline), and the same select or
  menu, item for item.
- **The line shows what matters.** The panel holds every property; the line
  holds the few a reader needs before opening it: what state this is in,
  since when, and what it touches. That is the status-like rows, at most two
  dates and the links to related entities. Mark everything else
  `inline="hide"`: audit detail (who, and the exact time), secondary
  timestamps, context that rarely changes (timezone), and anything the page
  already shows (a count on a section heading). Put the most important
  first: the line keeps the first four.
  Two parts are enforced by the kit: a placeholder value (`muted`) hides
  itself unless the row has a control that fills it, and the line never
  shows more than four pairs, in the order they are defined. What is hidden is counted in "More +N".
- **A filter is a pair.** Every filter outside the logs table is
  `InlineControlButton`: muted label, mono value, no chevron (`Period Last
  day`, `Tags Any`), identical to a pair on the property line. An unset filter
  reads `Any`. Do not write a filter into a sentence or give it a bordered
  or dashed button; a caveat about the filtered data goes in one muted line
  under the row. Table toolbars get theirs from `DataTableFacetedFilter`.
- **A multi-select row reads check, text, then icon and count.** The check
  leads in a slot it keeps while unchecked (`InlineCommandCheck`); the
  row's icon, flag or colour dot and its facet count are pushed right
  (`InlineCommandMeta`, `InlineCommandCount`), the count in a fixed column
  so the marks line up. No checkbox square. The popover is
  `InlineCommandContent` (250px) with a "Search …" `SearchField`.
  A single-select filter follows the same order through
  `InlineSelectContent`: it opens below its chip on the chip's left edge
  (never over it), the check leads, and it has no heading.
  The leading check is for filters only, on purpose: a list that sets a
  value (a form picker, a dropdown on a property row) keeps the check at
  the end of the row, so a filter and a setter never look alike.
- **Nav menus share one row.** A leading slot (an icon, or `NavMenuCheck`
  in a list you pick from), a mono label in foreground, an optional
  `NavMenuMeta` on the right, then a separator and the closing action. No
  identity card on top: the button that opens the menu already shows it.
- **A tag is a mark and a name.** `Tag` / `TagList`
  (`components/common/tag/tag.tsx`) wherever a monitor tag is shown: table,
  panel row, pickers, filter. A small rounded square in the tag's colour
  (square, because a round dot is a status), then the name. No pill, no
  border, no overlap; past three a list folds into "+N" with the rest on
  hover.
- **Every panel row is key and value.** A list of things too, one row each:
  its kind is the key, its name the value (`Monitor` / `API`). Do not repeat
  "Name" and "Type" per item, indent sub-rows with `└`, or put the name left.
  An empty list is one row with a muted value (`Notifiers` / `No notifiers`),
  not a sentence, and its section shows no count. Actions on a row go in the
  value's menu. Status is a dot plus plain text, never coloured text. The one
  exception is a navigation list such as the chat panel's Recent: titles to
  open, not properties.
- **One panel per entity.** Every tab of a monitor or a status page renders the
  same panel, so the toggle and the header icons keep their x from tab to tab.
  The toggle is named after its panel ("Toggle monitor").
  A panel row that edits a field is read-only on the tab whose form edits the
  same field: the form keeps its own copy and its Submit would undo the row.
- **Dates read one way.** 24-hour clock, short month. Read-only: `Dec 17, 15:10`
  with the full timestamp on hover. A picker shows the year:
  `Dec 17, 2026 15:10`. A date alone: `Dec 17, 2026`. Ranges use `→`. Durations
  are short (`17h 22m`). The helpers are in `apps/dashboard/src/lib/formatter.ts`.
- **Three radii, by depth.** 14px (`rounded-xl`) is the frame: the shell
  card and floating sheets. 10px (`rounded-lg`) is a container inside it:
  tables, cards, timelines, banners. 8px (`rounded-md`) is a control, and
  what a control opens: buttons, inputs, nav rows, chips, the workspace and
  user buttons, menus, select lists and popovers. Smaller marks shrink with their size. A box is never as round
  as the one that holds it.
- **A list row has one check, one meta, one count.** `RowCheck`, `RowMeta`
  and `Count` (`components/common/list/row.tsx`) are what every menu,
  filter and select row is built from; the nav and filter parts are aliases.
  A pair's classes live in `components/common/inline/pair.ts` for the
  property line and the filter chip alike.
- **A search field has no icon.** `SearchField`
  (`components/common/inline/search-field.tsx`) is the one in a table's
  filter bar (`bar`, the stock bordered input at 32px, so it stands apart
  from the borderless chips) and on top of a popover's list (`list`, a muted
  fill, 36px, edge to edge with a line under it: a rounded
  fill there reads as a second selected row; `dialog` is the same on top of
  a `CommandDialog`, 48px and clear of its close button). Form pickers and the option
  list use it too. Only the ⌘K palette and the nav row that opens it carry
  the search icon. `NavPeekSearch` shares its fill through
  `searchFieldClassName` and is mono, like the nav rows under it.
- **A filter row is `InlineControlGroup`.** It owns the 16px gap between
  chips; a caveat goes in one muted line under it.
- **A row that is saving keeps its value.** `PropertyItem saving` leaves the
  value on screen and makes the control inert. `pending` (a skeleton) is for
  a value that has not loaded, `disabled` for one the state forbids changing.
- **A value you can copy is `PropertyCopy`:** a button, whose tooltip
  confirms the copy or shows the text in full when the row clips it.
- **The right panel is not the stock sidebar.** `AppPanel` and the
  `SidebarPanel*` rows are our own markup: the stock sidebar assumes one per
  provider, with one open state, one cookie and its own phone sheet, while
  the panel docks inside the card and remembers its state per view.
- **Two control heights.** 32px (`h-8`) is a row in a vertical list: nav
  rows, the nav toggle, the right panel's rows and their controls. 28px
  (`h-7`) is a control in a horizontal bar or line: tabs, chips, property
  pairs, header actions, note buttons. Text is 14px and icons 16px in both,
  8px apart.
- **One focus ring.** `focus-visible:ring-ring/50 focus-visible:ring-3`. One
  exception: the search on top of a popover or dialog list has focus from the
  moment it opens and keeps it, so it shows no focus style: the line under it
  stays the separator's colour and the caret marks it.
- **Every divider is 1px.** The chrome's lines are not thinned on retina
  screens: they meet 1px card, table and composer borders, and a thinner
  line beside those reads as a different border.
- **Chrome dividers are `--hairline-color`.** The card's `--border` in light.
  In dark they are fainter, so the header and tab lines render the same grey
  as the card's own edge; content edges (table, stat card, filter search)
  render one grey of their own, a step brighter.
- **A table's row lines are `--table-line`.** `--border` flattened to one
  opaque colour in dark mode: Safari paints a collapsed row border twice,
  and a translucent line came out brighter than the table's edge.
- **Chrome dividers take no height.** The docked panel's left edge uses
  `hairline-l`, the same line turned, so it matches the ones it meets. The header, the tabs bar and the panel
  sheet's title use `hairline-b` (an inset shadow), so their controls share
  one centre line with the nav toggle.
- **Shell directions tried and dropped (December 2026).** The flat layout with
  a separate right sidebar had no depth and repeated the properties. Two cards
  with a gap (Split) set the panel apart from the page it describes. Tone steps
  without a raised edge (Tonal) were too faint in dark mode. Properties as
  bordered chips under the title read as another product's UI.
- **Section title plus count.** `Activity 10`, `Updates 3`. The count is mono
  and muted.
- **Spacing.** Lists `gap-4`, cards `px-4`, inside a row `gap-2.5`, stacked
  compact rows pull up with a short rail. Pages cap at `max-w-6xl`, detail
  pages with a `DetailMain` at `max-w-4xl`, header included. Padding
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

Every framed block in the dashboard is the same frame: a card, a list, a
table, a chart, a heatmap, a calendar. `bg-card`, `rounded-lg`, a 1px border.
What differs is what is in it, in this order:

- **Outside, above**: the section or group heading, its hint on the right, and
  the controls that change what the frame shows (period, percentile, tabs).
- **Inside, first row**: what heads the content. Metric cells on a chart
  (`ChartCardMetrics`), column heads on a table, the month and its arrows on a
  calendar.
- **Inside**: the content with everything that labels it: a chart's axes, a
  heatmap's months and weekdays, a calendar's weekday row. Nothing that labels
  the data floats around the frame. A plot runs to the frame's left and right
  edges with its axes as the only margin; empty and loading states keep the
  card's padding.
- **Inside, last row**: the footer strip.

A form card is the exception to the first line: it is a section of its own, so
its title and description are its first row.

The footer is one strip (`cardStripClassName`): under a 1px line, filled
`bg-card-strip` (a step back from the card in both themes), 52px tall, with the
card's side padding. In a list or a table it takes the row's height and the
cell's side padding instead (44px in a list, `tableStripClassName` in a table).
What goes in it depends on the frame:

- a form card: helper text on the left, the submit button on the right. A
  destructive or info card tints the strip and the border instead.
- a chart, a heatmap, a calendar or a table: what its colours and marks mean,
  never inside the plot. Entries are a round dot and a label; a heatmap and the
  range plot show the mark itself. When the metric cells already name every
  series with its dot, they are the legend and there is no strip.
- a list: its "show more" button, centred, the whole strip clickable.

A frame with nothing to say there has no footer; do not add an empty strip. A
table that paginates keeps its pager as its own row in the same fill, above
the strip.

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
  data-slot="button-create"
  data-limited={limit !== undefined}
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
  acts on the page: `C` creates, `F` opens feedback, `E` toggles the preview.
  Use `usePageShortcut`, or `isPageShortcut` in a handler of your own: both
  ignore key repeat, modifiers and typing inside inputs, textareas and open
  overlays. The key shows in the button, or in the tooltip of an icon button.
- **One create button.** A page's primary action is a `CreateButton`: filled,
  no icon, labelled "Create" plus the noun ("Create subscriber", not "Add"
  or "New"), on `C`. "Add" is for a row inside a form.
- **Targets.** 24×24px minimum on desktop, 44×44px where touch is likely:
  every 28px control (chip, pair, note button, filter reset) grows to
  `pointer-coarse:h-11`.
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
