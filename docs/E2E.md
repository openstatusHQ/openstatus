# End-to-end flows

A flow performs what a user does, in a real browser against the running apps,
and passes only when a second surface agrees with the UI. This file holds how
that works, the crucial flows, and an open TODO with everything left out.

**Status: step 1 of the build order is done.** `pnpm verify:e2e` runs the
eight tutorials in `scripts/tutorials` that need no checker, headless, in
assert mode, on a stack of its own. The flows, the larger stack and CI are not
built yet.

## Run it

```sh
pnpm verify:e2e                          # every flow, one after another
pnpm verify:e2e --flow post-status-report
pnpm verify:e2e --repeat 20              # 20 rounds on one stack
```

`scripts/e2e/run.mjs` starts sqld and the dashboard through
`scripts/dev-stack.mjs` on two free ports, with a throwaway database in a
temporary state folder, and stops them when it ends, fails or is interrupted.
If stopping them fails, the run exits non-zero and keeps the state folder,
whose path it prints.
It refuses to reuse anything already answering on those ports, so a running
dev stack on :8080 and :3001 is never touched. The dashboard dev server is
the exception: Next allows one per app dir, so stop yours first.

Only images from the dashboard itself have to load. The seed's icons point at
production sites, which block repeated headless runs; the recorder still
fails on them.

It prints pass or fail and the duration of each flow, and exits non-zero when
one fails. A failure leaves its evidence in `.e2e/<flow>/` (gitignored), or
`.e2e/<flow>.<round>/` with `--repeat`:
`error.txt` with the last `step()` label and the error, `screenshot.png` of
the full page, `console.log` with the browser console, failed requests and
4xx/5xx responses, and `trace.zip`, which `pnpm --filter
@openstatus/tutorials exec playwright show-trace <path>` opens. The
dashboard's log is copied to `.e2e/dashboard.log`.

Playwright is pinned in `scripts/tutorials`. A fresh machine needs its browser
once: `pnpm --filter @openstatus/tutorials exec playwright install
chromium-headless-shell`.

## Scope

Seven crucial flows, run one after another, in a CI job that does not block.
Everything else is in the TODO, and moves up when a bug or a risky change asks
for it. REST v1 is out of scope.

## Crucial flows

| Flow | What the user does | Passes when | Stack |
| --- | --- | --- | --- |
| `sign-in` | Requests a magic link, opens it, finishes onboarding | the dashboard opens on the new workspace; user, workspace and membership rows exist | dashboard |
| `status-page` | Creates a page, adds a component | the public page shows the component | + status page |
| `status-report` | Opens a report, posts an update, resolves it | the public page shows each step; the audit log has a row for each | + status page |
| `maintenance` | Schedules a maintenance | the public page lists it as upcoming, with the right window | + status page |
| `monitor` | Creates a monitor, edits it, deletes it | each change survives a reload; the row holds the saved values, then is gone | + checker |
| `alert` | Adds a webhook notifier to a monitor; the monitor fails, then recovers | an incident opens, the sink gets the alert, the incident resolves, the sink gets the recovery | + workflows |
| `subscribe` | Subscribes on the public page, verifies, then unsubscribes | a report update is delivered to the subscriber; after unsubscribing, the next one is not | + status page, workflows |

`status-report`, `maintenance` and `monitor` start from the tutorials of the
same story. A tutorial stays thin, since it is also a video; the assertions
live in the flow.

## How a flow runs

- **One driver.** `scripts/e2e/driver` builds the steps a tutorial gets
  (`click`, `type`, `expect`, `sql`, `sheet`, ...). `scripts/record.mjs` adds
  its cursor, pacing and screencast as one mode. Assert mode uses plain
  Playwright actions: `wait()` does nothing, `thumbnail()` and `cut()` are
  skipped.
- **One file per flow**, `scripts/e2e/flows/<name>.flow.mjs`, with a default
  export of steps, run by `pnpm verify:e2e` or alone with `--flow <name>`.
  None exist yet.
- **Its own workspace.** A flow creates a workspace, a user and a session, and
  never touches workspace 1. `createTestWorkspace` in
  `packages/db/src/test/factories.ts` makes the first two; the session is new
  work. Nothing is torn down: the database is thrown away.
- **One at a time.** The apps do not have the `SQLITE_BUSY` retry that Vitest
  installs, so parallel flows on one sqld could fail without a bug.
- **No fixed sleeps, no retries.** Wait for a locator, a URL or a response. A
  delivery check polls until a deadline, because outbox lanes poll every 5 s.
- **A toast is not a result.** Reload, then check a second surface.

## The stack

Step 2, not built yet. Today the stack is sqld and the dashboard. The plan:
`node scripts/dev-stack.mjs up --e2e` adds these. The API server, workflows and
the status page all default to port 3000, so each gets its own.

| Piece | How it runs locally |
| --- | --- |
| Status page | against the same sqld, page slug as the first path segment |
| Workflows | `serve.ts`, so the outbox and the scheduler run as in production |
| Checker | the real binary at `CHECKER_URL`; saving a monitor tests its URL through it |
| Sink | a preload in workflows that swaps `globalThis.fetch` for one reserved https hostname and records the requests, as `scripts/slack/fake.mjs` does for Slack |

Three limits shape the flows:

- **The checker cannot report a status locally.** It queues a Cloud Task aimed
  at the production workflows URL (`apps/checker/checker/update.go`). The
  `alert` flow posts to `/updateStatus` itself, with `CRON_SECRET`, for at
  least half of the monitor's regions. It proves alerting, not probing.
- **A sink on localhost is refused.** `safeFetch` blocks private addresses,
  hence the preload instead of a local URL.
- **No mail is sent in development.** The email client logs and returns. The
  `sign-in` flow takes its link from the dashboard log, `subscribe` takes its
  tokens from the database and checks the settled outbox row. Neither proves
  that an email goes out or reads right.

## Build order

1. **Runner.** Driver, assert mode, `pnpm verify:e2e` over the eight tutorials
   that need no checker. Done: 20 green rounds in a row.
2. **Stack.** Status page, workflows, checker and the sink behind `--e2e`; a
   workspace and session per flow.
3. **Flows.** The seven above. For each, break the feature once by hand and see
   the flow fail before it is merged.
4. **CI.** A non-blocking job that uploads the evidence of a failure, and a
   link to this file from `AGENTS.md`.

## TODO

Open work, roughly in the order it is worth doing. Remove a line when it ships;
add one when a bug reaches users that a flow should have caught.

### Next

- [ ] Make the CI job required, once it has been green for two weeks
- [ ] Capture email and check recipient, subject and links; needs a way to send
      outside production to a fake
- [ ] API key: create, call RPC, revoke, rejected. Needs the API in production
      mode with Unkey stubbed: in development any string passes as a key
- [ ] Invite a member, accept, change role, remove
- [ ] Webhook endpoint: create, receive a signed event, replay. Can use the sink
- [ ] Checker to workflows for real; needs a configurable target in place of
      the hard-coded Cloud Tasks URL

### More flows

- [ ] Status page access: password, email domain, IP restriction
- [ ] Custom domain, locales, theme, component groups and ordering
- [ ] Feeds, badge, `llms.txt`, markdown and status API
- [ ] Monitors: TCP, DNS, assertions, regions, tags, logs, private location
- [ ] Declared incidents: acknowledge, update, resolve
- [ ] Every notification provider: alert, recovery and degraded payloads
- [ ] Heartbeat ping, missed ping, recovery
- [ ] Billing through a Stripe fake; limits per plan, in the UI and the API
- [ ] Roles: what a member may not do, in the UI and by direct request
- [ ] RPC handler groups; MCP with OAuth; the Slack app on its existing fake
- [ ] Importers against recorded provider responses. The migrate tutorials stop
      before the import, so they cover only the form
- [ ] OAuth and SSO sign-in, expired invites, audit log page, chat, playbooks
- [ ] Marketing site: every route in the sitemap answers without console errors

### Coverage and gates

- [ ] `check:flows`: every dashboard and status page route has a flow or a
      waiver with a reason
- [ ] Mutation coverage: which services no flow calls
- [ ] Stop a pull request from weakening its own gate, changed flow files
      included
- [ ] `--affected`, parallel runs with one sqld per worker
- [ ] A `verify` skill for agents, and an explore mode that keeps the browser
      open where a flow ended

### Beyond scripted flows

- [ ] Seeded bugs: patches that each break one feature, which the suite must
      catch
- [ ] Accessibility scan, mobile viewport, dark theme, Firefox and WebKit
- [ ] Property and model-based tests for uptime aggregation and the incident
      lifecycle
- [ ] Performance budgets, migration upgrade path, self-host run
- [ ] Read-only smoke run after a deploy
