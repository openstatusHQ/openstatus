# Drafts

A draft is a stored request: the name of a service verb and the input it was
called with, in the `draft` table. Nothing is written to the entity tables,
no entity event is recorded and no subscriber is notified until someone
publishes it. Publishing runs the verb, as the publisher, with the stored
input: the same rows, audit rows, events and fan-out as a direct call.

So a draft is never a row of the thing it will create. The status page, the
entity webhooks and every reader of `status_report` or `maintenance` are
unchanged, and none can show unpublished text by forgetting a filter.

## Draftable verbs

`pnpm check:drafts` holds this table to
`packages/services/src/draft/registry.ts`.

| Verb | Export | Group | Acts on | Notify | Expires |
| --- | --- | --- | --- | --- | --- |
| `statusReport.create` | `createStatusReport` | `incidents` | a new row | yes | 24 hours |
| `statusReport.addUpdate` | `addStatusReportUpdate` | `incidents` | `status_report` (`statusReportId`) | yes | 24 hours |
| `statusReport.resolve` | `resolveStatusReport` | `incidents` | `status_report` (`statusReportId`) | yes | 24 hours |
| `statusReport.update` | `updateStatusReport` | `incidents` | `status_report` (`id`) | no | 24 hours |
| `maintenance.create` | `createMaintenance` | `incidents` | a new row | yes | from the input |
| `maintenance.addUpdate` | `addMaintenanceUpdate` | `incidents` | `maintenance` (`maintenanceId`) | yes | 24 hours |
| `maintenance.update` | `updateMaintenance` | `incidents` | `maintenance` (`id`) | no | 24 hours |

"From the input" is the start of the maintenance window. Every expiry falls
back to 24 hours when that moment is already past and is capped at 30 days
after the draft was created.

## Who drafts, who publishes

Each verb above is exported through `draftable()`, which decides per call
(`draftReason`), first match wins:

1. The caller passed `draft: true` (or draft options): stored.
2. The call is an agent turn (`ctx.via === "agent"`): stored, always. An
   agent never publishes; a person clicks Publish on the card.
3. The credential holds `<group>:draft` but not `<group>:write`: stored.
4. Otherwise the verb runs.

The return value says which: `{ state: "published", result }` or
`{ state: "draft", draft }`. An adapter handles both.

| Verb | Scope | What it does |
| --- | --- | --- |
| `listDrafts`, `getDraft` | `<group>:draft` | a draft is unpublished text, which `read` does not cover |
| `updateDraft` | `<group>:draft` | replaces the stored input or the expiry; `subjectReviewed` restarts the stale check; refused on another `version` than the one read |
| `discardDraft` | `<group>:draft` | discards it; nothing public existed. `reason: "abandoned"` marks a surface's housekeeping, the sweep records `expired`, and neither counts as a person turning the draft down |
| `publishDraft` | `<group>:write` | runs the verb as the publisher; an agent turn is refused |
| `announceDraftForReview` | `<group>:draft` | posts a link to the review screen in an open incident's Slack channel; see below |
| `sweepDrafts` | system | the `draft-sweep` cron in `apps/workflows` |

The scopes themselves are in `docs/SCOPES.md`.

## What publishing checks

- **Pending.** A draft is published once. Two publishes race on the row's
  status and one of them runs the verb.
- **Not expired.** Past `expiresAt` it is refused; `updateDraft` can extend
  it for seven more days. After that the sweep discards it.
- **Not stale.** A draft of a verb that acts on an existing row records a
  fingerprint of it: a hash of the row, its updates and its components. Not
  `updatedAt`, which has second resolution and misses a deleted update. If
  the fingerprint differs at publish, publishing is refused until `updateDraft` is called with `subjectReviewed`: the
  reviewer was shown the change and says the draft still fits. An edit or a
  later expiry alone does not clear it; it takes `<group>:write`, and an
  agent turn cannot.
- **The version that was read.** A draft's `revision` counts the edits of
  its input, and `version` is that number as an opaque string. A surface
  sends the one it showed with `publishDraft`, `updateDraft` and
  `discardDraft`, and a write on another version is refused inside the
  transaction: nobody publishes text they did not see, and no edit is lost.
  The dashboard and Slack always send it; for an API caller it is optional.
- **Still valid.** The stored input is parsed again with the verb's schema.
- **Notify.** The drafter's `notify` is a suggestion; the publisher's choice
  replaces it. Nothing is sent when a draft is saved.

A draft of a change acts on a row that exists. A report or maintenance that
is itself still a draft has no row: to change it, edit the draft
(`updateDraft`). There are no drafts that follow a draft.

## Drafts during an incident

A draft that waits is worthless during an incident. When an agent's draft
belongs to an incident that is still open, the incident's Slack channel gets
a link straight to the review screen (`/drafts/<id>`). The incident is the
one a new report names (`incidentId`), or the
one linked to the report the draft acts on.

- The Slack agent posts the draft's card where it was asked, with the same
  link.
- A credential's draft over RPC or MCP calls `announceDraftForReview` after
  the response (`apps/server/src/libs/draft-notice.ts`).
- A person's own draft announces nothing: they know it exists.

## Records

| Change | Audit | Event |
| --- | --- | --- |
| Saved | `draft.create` | `draft.created` |
| Edited, discarded, expired, published | `draft.update` | `draft.updated` |
| Removed by the sweep, 30 days after its last change (published, discarded) | `draft.delete` | `draft.deleted` |

Publishing also writes the audit row and the events of the verb itself.
`docs/AUDIT_LOGS.md` and `docs/EVENTS.md` hold the tables.

## Adding a draftable verb

No migration and no change to the entity's readers: the draft verbs, tools
and RPC methods work for any registered verb. The verb's own RPC and tool
gain a `draft` flag and a draft in their result. A verb on a new entity type
also needs a case in `loadSubjectFingerprint`, which fails to compile
without it.

1. Register it in `packages/services/src/draft/registry.ts` with
   `defineDraftable` and export `draftable(registration)`. Never rename a
   `verb`: it is stored on rows.
2. Export that from the verb's folder index in place of the verb. The lint
   rule `openstatus/services-draftable-through-wrapper` refuses an import of
   the verb's own file from anywhere else in the package; add the export's
   name to its `DRAFTABLE_EXPORTS`.
3. Keep the verb's own `requireScope` at `<group>:write`: `draftable()`
   stores the call for a lower scope, and a call that reaches the verb
   another way is refused and publishes nothing.
4. Add its row to the table above.
5. Add a `describeDraftable("<verb>", …)` call to
   `packages/services/src/draft/__tests__/draft.test.ts`. It runs the five
   cases every verb must pass, which `check:drafts` requires by name:
   - a draft credential's call stores a draft and writes nothing public
   - the verb itself refuses a draft credential
   - the draft can be edited
   - publishing produces the same rows and events as a direct call
   - a stale or expired draft is refused
6. In each adapter (tRPC, RPC, agent tool), return the draft when the result
   is `state: "draft"`.

Only `packages/services/src/draft` imports the `draft` table
(`openstatus/draft-table-stays-in-draft-services`).

## Not on the draft table

- Postmortems keep `status: draft | approved` on their own row and
  `approvePostmortem` keeps its rule.
- The V1 REST routes do not call the draftable verbs and cannot save a draft.
- A draft row keeps its verb's scope group, so a draft whose verb was removed
  is still listed, read and discarded; it can no longer be edited or published.
