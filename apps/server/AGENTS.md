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

## Route config

Resolve config once and pass it in; `createSlackRoute(config)` in
`apps/server/src/routes/slack/index.ts` is the pattern. Reading `env` at
request time forces tests to mutate the shared `process.env`, which leaks
between cases.

## MCP

Tools register through `registerScopedTool`, so a key never sees a tool its
scopes cannot call. A tool registered the plain way leaks regardless of the
key.

## RPC list methods

A shipped request or response field cannot change without breaking the
protocol, so every `List*` method has one shape, held by `check:rpc`: no paging
at all, or `optional int32 limit` and `optional int32 offset` in the request
with `int32 total_size` in the response. `ListNotifications` is the pattern, in
the proto and in the service that counts only for a full page. `PAGINATION_EXCEPTIONS` names what shipped with another shape and has callers;
do not add to it. A list read from Tinybird pages the same way: the pipe takes
`offset` and returns the window's count (`endpoint__heartbeat_list__v0`).
