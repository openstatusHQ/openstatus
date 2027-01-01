# AGENTS.md — apps/server

Hono on Node. Four surfaces under `apps/server/src/routes/`: `v1` (public
REST), `rpc` (ConnectRPC), `mcp`, and `slack`. `docs/SCOPES.md` lists every scope
and what requires it.

## Two scope gates, and both stay

- **Service level**: `requireScope` inside every verb. This is the real gate.
- **Transport level**: `requireGroupScope(group)` per V1 sub-router, the
  `scopeInterceptor` for RPC. V1 still issues inline Drizzle queries, so the
  middleware is the only gate there: `GET`/`HEAD` need `:read`, every other
  method `:write`, and a V1 route that mutates through a `GET` bypasses it.
  RPC maps each service to a group in `RPC_SERVICE_GROUP`; a method that
  belongs to another group needs an entry in `RPC_METHOD_GROUP`, or it is
  admitted with its service's group. `check:rpc` catches only stale entries.

New endpoints call a service verb. V1 is legacy; do not extend its pattern.

## Draftable verbs

`docs/DRAFTS.md` lists the verbs whose call can be stored as a draft. Each
returns `{ state: "published", result }` or `{ state: "draft", draft }`, and
every surface here answers both:

- **RPC**: the method is in `RPC_DRAFT_SCOPED_METHODS`, so the interceptor
  admits `:draft`. The handler passes `draftFlag(rpcCtx, group, req.draft)`:
  a credential without `write` must send `draft: true` and is refused
  otherwise, because a typed client that expects the resource would read
  nothing from a draft. The response carries the draft when nothing was
  published.
- **MCP**: the tool has `draft` set and its output is `draftableOutput(…)`.
  `publish_draft` is `agentTurn: false`: a credential may call it, the Slack
  and dashboard agents are never given it.
- **Slack**: an agent turn passes `via: "agent"`, so the verb always stores
  a draft, and the card (`draft-card.ts`) is that draft. Publish, Edit and
  Discard call the draft verbs as the person who clicked. The card is
  reconciled with the row at click time, not pushed when the draft changes
  elsewhere: it stores the version it showed (the draft's `version`), and a
  Publish click on another version redraws the card instead of publishing.
  A draft a turn saved and showed no card for is discarded when the turn ends.
  A turn's `update_draft` redraws the card the draft has in that thread.
  Every redraw is drawn from the stored row, with all its fields, and the
  version is recorded only after Slack accepted the card.
- **V1** is untouched: it requires `write` and runs the verbs directly.

## Route config

Resolve config once and pass it in; `createSlackRoute(config)` in
`apps/server/src/routes/slack/index.ts` is the pattern. Reading `env` at
request time forces tests to mutate the shared `process.env`, which leaks
between cases.

## MCP

Tools register through `registerScopedTool`, so a key never sees a tool its
scopes cannot call. A tool registered the plain way leaks regardless of the
key.

## RPC method shapes

A shipped request or response field cannot change without breaking the
protocol, so `check:rpc` holds a method to the shape of its kind when it is
added. It reads the descriptor `buf build` compiles; the rules are the
`CONVENTIONS` table in `scripts/check-rpc.mts`:

- **`List*`**: no paging at all, or `optional int32 limit` (1-100) and
  `optional int32 offset` (>= 0) in the request with `int32 total_size` in the
  response, which carries nothing but the items and that count.
  `ListNotifications` is the pattern, in the proto and in the service that
  counts only for a full page. A list read from Tinybird pages the same way:
  the pipe takes `offset` and returns the window's count
  (`endpoint__heartbeat_list__v0`).
- **`Delete*`, `Remove*`**: the response is `bool success`.
- **`Create*`, `Update*`**: the response is the one resource that was written.
  A draftable verb adds `optional openstatus.draft.v1.Draft draft`, set in
  the resource's place when the call was stored.
- **`Get*`, `List*`**: marked `NO_SIDE_EFFECTS`, or listed in
  `RPC_WRITE_SCOPED_READS` with the reason.
- **Any request**: a required `id` or `*_id` has `min_len = 1`.

A rule's `exceptions` name what shipped with another shape and has callers; do
not add to one. A convention worth holding gets a row in that table, not a
sentence here.

A field a client can send is bounded in the proto, so protovalidate turns an
oversized input away before the handler runs: a string has `max_len`, a
`pattern`, `in` or a format, a repeated field `max_items` (a map
`max_pairs`), an enum `defined_only`, a number a range. An `id` of ours is
exempt, `parseId` bounds it; one another system issues (`chat_id`) is not. `scripts/check-rpc.unbounded.json` lists the fields that
shipped without their rule. It only shrinks: `pnpm check:rpc --update` drops a
field that gained its rule, and nothing is added to it.

A handler turns an id into a number with `parseId` from `parse.ts`, never
`Number` or `parseInt`, which read `""`, `"1e3"` and `"0x10"` as other rows
(lint: `openstatus/rpc-handlers-parse-id`).

A handler reads the page with `pageOf(req)` from `adapter.ts`, never
`req.limit` inline (lint: `openstatus/rpc-handlers-page-of`). It does not
clamp, because the validation interceptor has already rejected a request
outside the proto's rules. A new paged list also needs a case in
`handlers/__tests__/list-pagination.test.ts`: it pages through every list it
can seed and sends each one a limit and an offset out of range.
