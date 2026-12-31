# Outbox

Work that leaves the database (an email, a POST to a customer URL, a page) or
that must not hold a request open (a fan-out over every subscriber) is a row
in the `outbox` table. The mutation writes the row on its own transaction;
`apps/workflows` claims it, runs it and records how it ended.

```ts
await enqueue(tx, webhookFanout, {
  dedupKey: eventSubjectKey(eventId),
  subjectKey: eventSubjectKey(eventId),
  workspaceId: ctx.workspace.id,
  payload: { eventId },
});
```

`packages/outbox` is the engine: `enqueue`, `cancel`, `forget`, the claim and
the drain loop. It knows no kind. A kind is defined next to its domain in
`packages/services/src/<domain>/kinds.ts`, and its handler is attached in
`apps/workflows/src/outbox/handlers/`. No check holds this file to the code,
so it names the file that owns each number instead of repeating it.

## What a row goes through

| State | Where it is | How it got there |
| --- | --- | --- |
| pending | `outbox` | `enqueue`, or a retry that wrote a new `next_attempt_at` |
| delivered | `outbox`, settled | the handler returned `delivered` |
| skipped | `outbox`, settled | the handler returned `skipped`: the thing it was about is gone or stale |
| canceled | `outbox`, settled | `cancel` on its subject key |
| failed | `outbox_dead_letter` | the handler returned `dead`, the payload did not parse, or the deadline passed |

Retention deletes settled rows and dead letters after a while and adds their
counts to `outbox_summary`. A row is in exactly one of the three tables, so a
count over a subject reads all three (`countBySubject`, or
`page-update/delivery-status.ts` for many subjects at once).

Delivery is at least once. A worker that dies after the send and before the
settle leaves a lease that lapses, and a peer sends the row again.

## Rules for the enqueue side

- **Enqueue on the mutation's transaction.** The row commits with the change
  or not at all. An enqueue after the commit is a notification that a crash
  loses.
- **A payload holds ids.** The handler reads the current rows when it runs.
  Two kinds carry a snapshot instead. `monitor.notification` does because a
  monitor row is overwritten on every change, so the facts of a transition
  exist nowhere else. `escalation.delivery` does because the step renders the
  title and message when it runs, and the delivery sends that text.
- **A payload that does not parse is dead on its first claim**, with no retry.
  A change to a payload schema has to accept the rows already queued: add
  optional fields, and remove a field only once no pending row carries it.
- **The dedup key names the thing that happened**, not the attempt to record
  it, so a second call is a no-op. It is unique across every kind, and a
  collision is dropped without an error, so start it with the domain as the
  key builders in `kinds.ts` do. It is unique among rows still in `outbox`
  only. Once a row is dead-lettered or pruned, the same key can be enqueued
  again.
- **The subject key is what `cancel`, `forget` and the counts address.** Pick
  the thing a user disables or deletes: a webhook endpoint, an escalation run,
  an update.
- **An ordering key is a queue, and one stuck row blocks it.** A row is not
  claimed while an older pending row shares its key, across every kind, until
  that row settles or is a lease past its deadline. Use one only where order
  is the point (an alert before its recovery), and keep the deadline of
  everything on that key short enough to live with. `webhook.delivery` has
  none on purpose.
- **A deleted thing's rows go in the same transaction.** `cancel` keeps the
  record and stops pending rows from being claimed; use it when the thing is
  disabled or still has history to show. It does not stop a send already in
  flight: if that send succeeds, the row is recorded as delivered. `forget` deletes every row of the subject, dead letters and
  summary included. Most tables are not `AUTOINCREMENT`, so a key built from
  an id can come back for a new row: those delete paths must `forget`, or the
  new row inherits the old one's dedup keys and counts.
- **`kinds.ts` runs on Edge.** It is imported by the enqueue side and the
  delivery side, so it imports nothing that cannot run there. Import
  `defineKind` from `@openstatus/outbox/kind`, not the package root.

Two writers insert into `outbox` with their own SQL, to write many rows in
one statement: `apps/workflows/src/checker/transition.ts` and
`packages/services/src/page-update/fanout.ts`. Neither goes through
`enqueue`, so nothing parses the payload at write time. Change the kind's
schema and the `json_object` together. `json_object` writes `null` for a
missing value, so the schema has to accept `null` for those fields.

## Rules for a handler

- **Throw to retry, return to settle.** `delivered`, `skipped` and `dead` are
  final. A throw, a timeout, or a row left out of a `deliverBatch` map is a
  retry with backoff.
- **There is no attempt limit.** The deadline is the only bound: a retry that
  would land past it is a dead letter. Size the deadline by asking when the
  message stops being worth sending. A page about an outage that ended an hour
  ago is worse than no page.
- **Return `dead` for what a retry cannot fix**: a revoked Slack token, a 410
  from a webhook endpoint, an error the provider calls permanent. A 429 or a
  5xx is a throw. Retrying a permanent failure until the deadline hides it
  for hours.
- **Return `skipped` when there is nothing left to do**: the row it points at
  was deleted, the subscriber left, the step is stale. Check ownership too. A
  reused id can point at another workspace's row.
- **Sends are repeated, so make them idempotent.** Pass the provider an
  idempotency key built from the row (the dedup key, or the delivery id), or
  make the write a no-op the second time, as the fan-outs do.
- **Do not retry inside the handler.** The row is the retry. A loop inside
  `deliver` races the lease.
- **`load` reads once for the whole claim.** Use it instead of a query per
  row. If it throws, every row of the kind in the claim retries.
- **Pass `ctx.signal` to the send.** It aborts at the handler's timeout and at
  shutdown. `timeoutMs` has to cover the reads and writes around the request,
  not only the request. The lease is computed from the lane's batch,
  concurrency and timeouts (`runtime/timing.ts`), so raising one lengthens how
  long a crashed worker's rows wait.
- **Writes that must commit with the delivery go in `settleStatements`.** They
  run in the same batch as the settle. They also run when the row was
  forgotten mid-send, so they must be safe without it.
- **`onDelivered` and `onDead` are best-effort.** They run after the commit, a
  throw is only logged, and a process that dies between the two never runs
  them. Domain state that depends on `onDead` needs a scheduled task that
  finds what the hook missed (see below).
- **Take dependencies as an argument.** Each handler file exports a `deps`
  type with the real defaults, and its tests pass fakes.

## Fan-out

One event that reaches many recipients is two kinds: a fan-out row the
mutation enqueues, and one delivery row per recipient that the fan-out handler
writes. The mutation stays one insert however many recipients there are, and
each recipient retries and fails alone.

- The fan-out handler must be safe to run twice. Delivery rows carry a dedup
  key per recipient, and writes go in slices, so a retry skips what the first
  attempt wrote.
- It wakes the lanes it wrote to every time it succeeds, not only when it
  wrote rows. After a retry, the rows of the earlier attempt are still
  waiting.
- A fan-out that dies has sent nothing to the recipients it never reached.
  Report it louder than a dead delivery.

## Lanes

A lane is a drain loop with its own batch size and concurrency (`LANES` in
`apps/workflows/src/outbox/index.ts`). A kind names its lane; a slow kind
shares its lane's pool with every other kind there, so give it its own lane
before it starves the rest.

- A lane whose rows are written outside the workflows process needs `pollMs`.
  Nothing else tells it a row arrived.
- A lane whose rows are written in process is woken with `outbox.wake(lane)`
  after the commit. A wake is a hint. The row is durable without it.
- `generic-outbox-drain` runs every minute on every lane as the backstop, and
  sweeps pending rows past their deadline into the dead letters first. The
  sweep waits five minutes and a lease past the deadline, so an expired row
  shows as pending for that long.

Two machines run the same loops. The claim is one atomic `UPDATE`, so they
never hold the same row, and every scheduled task here is safe on both.

## Dead letters

A dead letter is a row that will not be sent. Nothing moves one back to
`outbox`, and nothing should: a row dies because its deadline passed or the
failure is permanent. Recovery is a new row, made by the domain.

| Kind | What `onDead` does | How it is recovered |
| --- | --- | --- |
| `monitor.notification` | Sentry, one event per row | it is not: the alert is late by then |
| `page_update.fanout` | Sentry; the dashboard shows the update as `failed` or `partial` | `notifyStatusReport` or `notifyMaintenance` again: the dedup key is free, and the new fan-out writes only recipients with no row and no dead letter. See the limits below |
| `page_update.email` / `.webhook` / `.slack` | Sentry, grouped by kind and workspace | listed under the update's failures; the fan-out does not write a recipient again while its dead letter exists |
| `webhook.fanout` | Sentry | no path today: no endpoint receives the event |
| `webhook.delivery` | fails the `webhook_delivery`, and the endpoint with it when nothing has reached it; logged, not reported | the user replays it, which is a new delivery with its own id |
| `alert_event.process` | Sentry; marks the event failed | the user replays the event, which is a new event. Only a failed event that still has its body can be replayed |
| `escalation.step` | marks the run failed; Sentry | a new run |
| `escalation.delivery` | records `delivery_failed` on the run; Sentry | it is not resent; the run carries on |

Repeating a notify after a dead `page_update.fanout` has three limits:

- The new fan-out skips a recipient only while that recipient's row or dead
  letter still exists. Once retention has pruned them (the delivery kinds'
  `retentionDays`, and the dead-letter retention in `runtime/engine.ts`), the
  recipient is written and sent again. Repeat soon after the failure, not
  weeks later.
- The dead fan-out stays on record, so the dashboard keeps showing the update
  as `partial` after the repeat delivered.
- A repeat while the first fan-out row is still pending is a no-op.

Alert events have the same kind of gap. The sweep in
`packages/services/src/alert/sweep.ts` clears the bodies of older events, and
an event whose `onDead` never ran stays `accepted`, which a replay rejects.
No scheduled task settles that one.

Because the hooks are best-effort, two scheduled tasks settle what they
missed: `webhook-stale-deliveries` (`failStaleDeliveries`) and
`escalation-stale-runs` (`failStaleEscalationRuns`). A new kind that keeps
state outside the outbox needs the same.

Report from `onDead` by ids only, grouped per workspace. A sweep after an
outage can retire thousands of rows in one call, and a payload can carry an
address.

To see what died, read the table. `final_error` is the last error the handler
threw or returned.

```sql
SELECT kind, count(*), max(died_at), final_error
FROM outbox_dead_letter
WHERE died_at > unixepoch() - 86400
GROUP BY kind, final_error
ORDER BY count(*) DESC;
```

The engine logs `Outbox rows settled` once per kind and subject of a claim
(it reaches Axiom through `workflow-otel`), `Outbox row dead-lettered` for
each dead letter, and `Outbox drain failed` when a claim or a settle threw.

## Tests

- The engine's tests run on an in-memory store
  (`packages/outbox/src/runtime/__tests__/memory-store.ts`); the store's run
  on the shared sqld.
- Rows are committed, since the store writes with `db.batch` and a test
  transaction cannot run that. Give every suite its own kind prefix and
  ordering keys (`testRun` in `packages/outbox/src/__tests__/fixtures.ts`),
  and clean up by that prefix.
- A suite that drains the real table passes `workspaceIds` to `createStore`,
  so it claims and sweeps only its own rows.

## Adding a kind

1. Define it with `defineKind` in the domain's `kinds.ts`, with its key
   builders beside it. Choose the deadline first, then the retention, and a
   `backoff` only if the default of seconds does not fit (a customer endpoint
   that is down for hours).
2. Enqueue it in the service function, on its `tx`. Add `cancel` or `forget`
   to every path that disables or deletes the subject.
3. Write the handler in `apps/workflows/src/outbox/handlers/`, attach it in
   `initOutbox`, and give it an `onDead`.
4. Pick a lane, or add one to `LANES`. Rows written outside workflows need a
   lane that polls.
5. If the kind keeps state outside the outbox, add the scheduled task that
   settles what `onDead` missed, and a row to the dead-letter table above.
6. Test the handler with fake deps for each outcome (delivered, skipped, dead,
   a throw), and the enqueue in the service's own tests.
