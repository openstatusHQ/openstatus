> Consolidated into [ON-CALL-MVP-PLAN.md](./ON-CALL-MVP-PLAN.md). This file is kept for history.

# 11 — Permissions and access (future scope)

**Status:** Deferred — not in MVP
**Depends on:** Nothing
**Revisit before:** Multiple teams, external source owners, public API, or an
enterprise security review

## 1. MVP access rule

The MVP uses workspace membership as the only on-call gate.

- Any workspace member may view and configure schedules, shifts, series,
  overrides, event sources, routes, and pages.
- Any workspace member may acknowledge and resolve.
- No owner or admin branch exists inside the on-call product.
- No on-call API key scopes exist.
- Existing platform roles still exist elsewhere. The on-call MVP does not read
  them.

Two safeguards remain, and neither is role-based:

1. A source secret is shown only in the creation or rotation response. A stored
   secret is never returned to any user.
2. Raw event payloads are not displayed in the MVP. Only normalized fields and a
   failure reason are shown.

## 2. Why deferred

The MVP serves one team that already shares a workspace. Role gating adds setup
and test surface without changing the golden path.

Deferring permissions must not defer the two safeguards above. Every member can
configure sources, so a stored secret or raw payload viewer would widen access
to third-party data.

## 3. Proposed future model

Two axes:

- **Workspace role** gates configuration. Roles are `owner`, `admin`, and
  `member`.
- **Assignment** gates paging. Primary and secondary are assignments, not
  permission roles.

Owner would equal admin for on-call powers. Ownership only adds transfer of
ownership.

### Configuration

| Action | Member | Admin | Owner |
| --- | --- | --- | --- |
| View overview, calendar, and shifts | Yes | Yes | Yes |
| Create, edit, delete shift | No | Yes | Yes |
| Create, edit, delete shift series | No | Yes | Yes |
| Create or cancel exception | No | Yes | Yes |
| Create or delete override for another person | No | Yes | Yes |
| Request self-removal for own assignment | Yes | Yes | Yes |
| Assign responders to a shift | No | Yes | Yes |
| Configure escalation policy | No | Yes | Yes |
| Configure severity route and mapping | No | Yes | Yes |

### Event sources

| Action | Member | Admin | Owner | API key |
| --- | --- | --- | --- | --- |
| List sources | Yes | Yes | Yes | `oncall:read` |
| Create source | No | Yes | Yes | `oncall:write` |
| Disable or enable source | No | Yes | Yes | `oncall:write` |
| Delete source | No | Yes | Yes | No |
| Rotate or revoke secret | No | Yes | Yes | No |
| Send test page | No | Yes | Yes | `oncall:write` |
| View source event log | No | Yes | Yes | No |
| View raw payload | No | Yes | Yes | No |
| View mapping and routing config | Yes | Yes | Yes | `oncall:read` |

### Pages

| Action | Member | Admin | Owner | API key |
| --- | --- | --- | --- | --- |
| View page list and detail | Yes | Yes | Yes | `oncall:read` |
| View actor, time, and surface | Yes | Yes | Yes | `oncall:read` |
| View delivery summary | Yes | Yes | Yes | `oncall:read` |
| View full delivery diagnostics | No | Yes | Yes | No |
| View own device delivery detail | Yes | Yes | Yes | N/A |
| Acknowledge triggered page | Yes | Yes | Yes | No |
| Manually resolve page | Yes | Yes | Yes | `oncall:write` |
| View timeline after resolve | Yes | Yes | Yes | `oncall:read` |

Acknowledgement would stay human-only. An API key could resolve, because source
resolve already resolves pages.

### Audit and data

| Data | Member | Admin | Owner |
| --- | --- | --- | --- |
| Page timeline | Yes | Yes | Yes |
| Schedule and shift change audit | No | Yes | Yes |
| Override and self-removal audit | No | Yes | Yes |
| Source and secret rotation audit | No | Yes | Yes |
| Permission and membership audit | No | Yes | Yes |
| Raw payload | No | Yes | Yes |
| Audit export | No | Deferred | Deferred |

## 4. Proposed scopes

New group `oncall`, matching existing lowercase group names.

| Scope | Covers |
| --- | --- |
| `oncall:read` | `listShifts`, `getShift`, `listOverrides`, `listPages`, `getPage`, `listPageEvents`, `listEventSources`, `getEventSource` |
| `oncall:write` | `createShift`, `updateShift`, `deleteShift`, `createShiftSeries`, `updateShiftSeries`, `deleteShiftSeries`, `createOverride`, `deleteOverride`, `requestSelfRemoval`, `createEventSource`, `updateEventSource`, `deleteEventSource`, `sendTestPage`, `resolvePage` |

Blocked for every API key:

- Acknowledge page.
- Rotate or revoke source secret.
- Read raw payload.
- Read configuration audit.
- Delete event source.

Implementation when revived:

- Add `oncall:read` and `oncall:write` to the `Scope` union.
- Extend `matches-scope.ts`.
- Add the group to `SCOPES.md` and its verb tables.
- Regenerate the scope check with `pnpm check:scopes`.

## 5. Rules

1. Responder is an assignment, not a permission.
2. Owner equals admin for on-call powers.
3. A member cannot edit their own shift. They request self-removal instead.
4. Actor is always the authenticated user.
5. Non-member sees not found, not forbidden.
6. Admin reading a raw payload or rotating a secret is audited.
7. A deleted user keeps an immutable display-name snapshot in audit.
8. An API key write records the key name and the creating user where known.
9. Secret values appear only in the creation or rotation response.
10. Permission checks run before input parsing and before any database read.

## 6. Revisit triggers

- A second team needs its own schedule.
- A customer wants an API key that touches on-call only.
- A source is owned by someone outside the core team.
- An enterprise review asks for least privilege.
- Raw payload viewing is requested.

## 7. Deferred beyond this model

- Delegated source-owner role.
- Per-source permission grants.
- Audit export.
- Service-account identity for automated acknowledgement.
