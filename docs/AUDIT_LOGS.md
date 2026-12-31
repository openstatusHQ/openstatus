# Audit logs

A mutation in `packages/services` that changes what a workspace holds leaves
a row in `audit_log`, written on the mutation's own transaction. A no-op
update and the writes under "Mutations without an audit row" leave none.

```ts
await withTransaction(ctx, async (tx) => {
  const after = await tx.update(monitor).set(…).returning().get();
  await emitAudit(tx, ctx, {
    action: "monitor.update",
    entityType: "monitor",
    entityId: after.id,
    before,
    after,
  });
});
```

`emitAudit` (`packages/services/src/audit/emit.ts`) is fail-closed: an entry
the catalog does not accept throws and rolls the mutation back. The catalog is
`auditActionSchema` in `packages/db/src/schema/audit_logs/validation.ts`.

## The row

- **Three verbs only**: `create`, `update`, `delete`. Acknowledge, resolve,
  rotate, revoke and rename are whichever of the three they structurally are;
  `changed_fields` says what the operation did.
- **Snapshots follow the verb**: `create` takes `after`, `delete` takes
  `before`, `update` takes both. The `AuditEntry` type enforces it at the call.
- **`changed_fields`** is the top-level diff of `before` and `after`, without
  `createdAt` and `updatedAt`. It is `null` on a create or a delete.
- **A no-op update writes nothing**: both snapshots, no difference, no
  `metadata`.
- **`metadata`** holds context the snapshot cannot show: `clonedFromMonitorId`,
  the report an update belongs to, a change that lives in a join table. A
  variant accepts it only where the catalog says so.
- **The actor** (`actor_type`, `actor_id`, `actor_user_id`) comes from `ctx`,
  never from the caller's input.
- **No foreign keys**: a row outlives its workspace, its user and its entity.

Writing is not gated by plan. Reading is: the `audit-log` plan limit, the
`read` scope (snapshots span every scope group, see `docs/SCOPES.md`), and a
fixed 14-day window in `listAuditLogs`.

## Entities

`pnpm check:audit-logs` reads this table against the catalog, the actions
`packages/services/src` emits, and `SECRET_FIELDS` in
`packages/services/src/audit/redact.ts`.

| Entity | Verbs | Redacted fields | Notes |
| --- | --- | --- | --- |
| `monitor` | `create` `update` `delete` | | |
| `monitor_tag` | `create` `update` `delete` | | |
| `monitor_incident` | `create` `update` | | an outage opened, acknowledged or resolved by a check result or a member |
| `monitor_maintenance_window` | `create` `update` `delete` | | |
| `private_location` | `create` `update` `delete` | | `token` is kept: it is shown in the dashboard to every member who can read the log |
| `environment_variable` | `create` `update` `delete` | `value` | values are often tokens; a change still lands in `changed_fields` |
| `page` | `create` `update` `delete` | `password` | |
| `page_component` | `create` `update` `delete` | | |
| `page_component_group` | `create` `update` `delete` | | |
| `page_subscriber` | `create` `update` `delete` | `token` `webhookUrl` | a component-scope change is an `update` with `metadata` only |
| `status_report` | `create` `update` `delete` | | |
| `status_report_update` | `create` `update` `delete` | | |
| `maintenance` | `create` `update` `delete` | | |
| `maintenance_update` | `create` `update` `delete` | | |
| `incident` | `create` `update` `delete` | | |
| `incident_event` | `create` | | timeline entries are append-only |
| `incident_postmortem` | `create` `update` | | |
| `playbook` | `create` `update` `delete` | | |
| `alert_source` | `create` `update` `delete` | `token` `previousToken` `signingSecret` | `update` covers a token rotation |
| `alert` | `create` `update` | | an alert opened, or resolved by its sender or by expiry; repeats and raw events are not audited |
| `alert_event` | `create` | | replays only; received events are not audited |
| `escalation_path` | `create` `update` `delete` | | |
| `escalation_run` | `create` `update` | | |
| `oncall_device` | `create` `update` `delete` | `expoPushToken` | push tokens are credentials |
| `notification` | `create` `update` `delete` | `data` | the provider config holds webhook URLs and API keys |
| `webhook_endpoint` | `create` `update` `delete` | `url` `secret` `previousSecret` | `update` covers a rotation and a disable, by a member or by the delivery side |
| `webhook_delivery` | `create` | | replays and test sends only; a delivery from an event's fan-out has no actor |
| `workspace` | `update` | | |
| `workspace_sso` | `create` `update` `delete` | | |
| `member` | `create` `update` `delete` | | |
| `invitation` | `create` `update` `delete` | | the token is stripped from the snapshot before the call |
| `user` | `delete` | | |
| `api_key` | `create` `delete` | | the snapshot leaves the hashed token out |
| `oauth_grant` | `create` `delete` | | `delete` covers every revocation path |
| `integration` | `create` `update` `delete` | | |
| `slack_user` | `create` `delete` | | |

A redacted field is stored as `[redacted]`. The diff runs on the raw
snapshots first, so a rotated secret still lands in `changed_fields`.

## Mutations without an audit row

Lint (`openstatus/services-mutation-guards`) fails a services function that
writes to the database without calling `emitAudit`. A write that is not a
member's action carries the inline disable with its reason: delivery and
outbox bookkeeping, scheduled retention, system ingest of third-party status
pages and of inbound alert events, last-used stamps, sign-in. `openstatus/services-audit-on-tx` fails an
`emitAudit` that writes on anything but the enclosing transaction.

On-call device state reports and delivery-worker bookkeeping (`deviceConfiguration`,
`lastReportedAt`, `lastDeliveredAt`, `tokenInvalidatedAt`) are telemetry rather
than member actions and do not write audit rows. Services that write these fields
must carry an inline `openstatus/services-mutation-guards` disable with this
reason.

The legacy `/v1` REST routes write without the services layer and audit
nothing.

## Adding a verb

1. Pick `create`, `update` or `delete`. An operation that is none of them
   probably does not belong in the log.
2. A new entity or verb: add the variant to the catalog and the row above.
3. Call `emitAudit(tx, ctx, …)` inside the `withTransaction` callback, with
   the rows as read and written, not the input.
4. A credential on the row: add the field to `SECRET_FIELDS`, the column
   above, and a case to
   `packages/services/src/audit/__tests__/no-secrets.test.ts`. A credential
   in `metadata` is not redacted; leave it out.
5. Assert the row in the verb's test with `readAuditLog`.
6. Decide the webhook event in `docs/EVENTS.md`: `pnpm check:events` fails
   until the entity is in one of its tables.

The check matches action literals, not the call graph: it does not prove a
verb reaches its `emitAudit`. Lint and the tests in step 5 hold that.
