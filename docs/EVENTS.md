# Events

A mutation that changes a resource an integration can follow records a
webhook event next to its audit row (`docs/AUDIT_LOGS.md`):

```ts
await emitAudit(tx, ctx, { action: "monitor.update", … });
await emitEvent(tx, ctx, { type: "monitor.updated", data: { monitor: String(id) } });
```

`emitEvent` (`packages/services/src/webhook/emit.ts`) writes the `event` row
and enqueues its fan-out on the caller's transaction, so both commit with the
mutation or not at all. An event is thin: a type and the ids of what changed,
never a copy of the resource. The catalog of types and the shape of each
`data` is `packages/webhook/src/events.ts`; a type or `data` it does not
accept throws and rolls the mutation back.

`pnpm check:events` reads the three tables below against the `emitAudit`
calls in `packages/services/src`. Every audited mutation is in exactly one of
them, so a new verb cannot ship without the decision being made here.

## Audited entities with events

A function that audits one of these entities must record an event in the same
function: `emitEvent`, `emitEvents`, or a helper named `emit…Changed`.

| Audit entity | Event family | Notes |
| --- | --- | --- |
| `status_report` | `status_report` | |
| `status_report_update` | `status_report_update` | `data` names the update and its report; the report's `status_report.updated` is sent too |
| `maintenance` | `maintenance` | |
| `maintenance_update` | `maintenance_update` | `data` names the update and its maintenance; the maintenance's `maintenance.updated` is sent too |
| `incident` | `incident` | every change after the declare is `incident.updated`, a status change and a resolve included |
| `monitor` | `monitor` | configuration only; a monitor going down or recovering is not an event |
| `page` | `status_page` | |
| `page_component` | `page_component` | not `status_page.updated` |
| `notification` | `notification` | |
| `private_location` | `private_location` | |
| `draft` | `draft` | `created` when saved; `updated` for an edit, a discard, an expiry and a publish; `deleted` when the sweep removes the row. Publishing also records the events of the verb the draft held. See `docs/DRAFTS.md` |

## Audited entities without events

No event family exists for these. Adding one is a product decision: a catalog
entry, a row above, and the public reference
(`apps/web/src/content/pages/docs/reference/webhooks.mdx`).

| Audit entity | Why |
| --- | --- |
| `page_component_group` | groups only arrange components; `page_component.*` covers what a visitor sees |
| `page_subscriber` | subscriber emails and targets stay out of integrations |
| `incident_event` | timeline notes are internal to the incident |
| `incident_postmortem` | drafts and approvals are internal to the incident |
| `monitor_incident` | monitor state, sent through notification channels |
| `monitor_maintenance_window` | monitor state, not configuration an integration syncs |
| `monitor_tag` | a tag change on a monitor sends `monitor.updated` |
| `playbook` | agent instructions, not a resource integrations follow |
| `alert_source` | the receiver's own configuration, like `webhook_endpoint` |
| `alert` | internal for now, like `monitor_incident` |
| `alert_event` | a replay is a received request again, not a change |
| `escalation_path` | internal escalation routing config; webhook event family deferred until external integrations need it |
| `escalation_run` | internal escalation runtime state; webhook event family deferred until external integrations need it |
| `webhook_endpoint` | the receiver's own configuration |
| `webhook_delivery` | a replay or a test is a delivery, not a change |
| `workspace` | account administration |
| `workspace_sso` | account administration |
| `member` | account administration |
| `invitation` | account administration |
| `user` | account administration |
| `api_key` | credentials |
| `environment_variable` | credentials |
| `oauth_grant` | credentials |
| `integration` | account administration |
| `slack_user` | account administration |

## Verbs that audit without an event

Functions that audit an entity from the first table and record no event on
purpose. Each is stated in the public reference, so removing a row changes
what receivers get.

| Function | Why |
| --- | --- |
| `setPrivateLocationStatus` | health derived from the agent heartbeat, not a configuration change |
| `writePagePhase` | provider import: bulk and historical |
| `writeComponentsPhase` | provider import: bulk and historical |
| `writeMonitorsPhase` | provider import: bulk and historical |
| `writeIncidentsPhase` | provider import: bulk and historical |
| `writeMaintenancesPhase` | provider import: bulk and historical |

The legacy `/v1` REST routes write without the services layer and record no
event either. No check sees them; they are listed in the public reference.

## Adding a verb

1. It audits an entity from the first table: call `emitEvent` on the same
   `tx`, right after `emitAudit`. `created` and `deleted` follow the audit
   action; any other change is `updated`.
2. It deletes rows a cascade removes: record one `*.deleted` per row, as if
   each had been deleted on its own (`deletePage` is the reference).
3. Add the event to the verb's test: `packages/services/src/webhook/__tests__`
   pins which events each mutation records.
4. A new event type also needs its catalog entry, the dashboard label
   (`apps/dashboard/src/data/webhooks.client.ts`) and a row in the public
   reference.

The check matches call names inside one top-level function, not the call
graph: a verb that audits two entities and records one event passes. The
tests in step 3 are what pin the behaviour.
