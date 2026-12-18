> Consolidated into [ON-CALL-MVP-PLAN.md](./ON-CALL-MVP-PLAN.md). This file is kept for history.

# 10 — Acknowledgement awareness and audit

**Status:** Draft — acknowledgement rules locked
**Depends on:** [`04-escalation-pages.md`](./04-escalation-pages.md)
**Next:** [`12-device-readiness.md`](./12-device-readiness.md)

## 1. Purpose

Close the remaining questions after acknowledgement:

- Who learns that a page was acknowledged?
- Which notification priority is used?
- What appears on the page timeline?
- What is written to the audit log?
- How do duplicate or concurrent acknowledgements behave?

Push remains the only paging channel in the MVP.

## 2. Locked behaviour

- Any workspace member may acknowledge a triggered page.
- Acknowledgement stops future escalation.
- Page records actor, time, and surface.
- Page states remain triggered, acknowledged, resolved.
- Resolve may happen while triggered or acknowledged.
- Resolve keeps the acknowledgement actor when one exists.
- Acknowledgement after resolve is a no-op.
- Concurrent acknowledgement and resolve produce one final state.
- Acknowledgement does not resolve the page.
- Reopen after resolve creates a new page occurrence.

## 3. Notification rule

Send a normal-priority acknowledgement update only to responders who were
successfully paged on that page and are not the acknowledging user.

A responder counts as successfully paged when:

- They were the target of a fired escalation step.
- At least one page delivery to them was accepted as sent or delivered.

A responder whose every delivery failed is not notified about the
acknowledgement.

This means:

| Situation | Acknowledgement push |
| --- | --- |
| Primary acknowledges before secondary paged | None |
| Secondary acknowledges after being paged | Normal push to primary |
| Primary acknowledges after secondary paged | Normal push to secondary |
| Both responders paged; one acknowledges | Normal push to the other |
| Other workspace member acknowledges | All successfully paged responders |
| No responder was successfully paged | None |
| Repeated acknowledgement | None |
| Acknowledgement after resolve | None |
| Ack fails authentication | None; acknowledgement is not recorded |

Rules:

- Exclude the acknowledging user across all of their devices.
- Do not notify people who were not paged.
- Do not notify unpaged workspace members.
- Do not notify a person whose step never fired.
- Send once per successful acknowledgement.
- Concurrent acknowledgements send only the winner's update.
- Ack-update failure never reopens escalation.

## 4. Notification priority

Acknowledgement notifications are informational.

- Normal push priority.
- No DND bypass.
- No Critical Alerts requirement.
- Do not reuse the paging channel urgency.
- Failure to deliver an acknowledgement update does not reopen the page.

Page delivery warnings remain in the page history if the update fails.

## 5. Notification content

Minimum content:

- Acknowledged actor.
- Page title.
- Acknowledgement time.
- Link to page.

Do not put sensitive event payload details into the lock-screen notification.

Long titles truncate. Full context stays behind authentication.

## 6. Page timeline visibility

All workspace members who can view on-call pages see:

- Page state.
- Person paged for each step.
- Active shift and override.
- Who acknowledged.
- Acknowledgement time.
- Acknowledgement surface.
- Source and severity.
- Delivery summary.

Admins see full delivery attempts, provider errors, and receipts. Members see
success or failure summary without raw provider diagnostics, and full detail for
their own devices.

The current on-call roster may differ from the roster that received the page.
Show both without implying the current roster was paged.

## 7. Audit visibility

The MVP has no role-gated audit.

The page timeline is visible to every workspace member. It records page created,
step fired and target, delivery summary, acknowledgement actor, time and surface,
resolve, and reopen.

Configuration audit is kept for support but is not surfaced in the MVP. It becomes
role-gated with future permissions. Raw payloads are not displayed in the MVP.

### Visibility matrix (MVP)

| Data | Every member |
| --- | --- |
| Page state and timeline | Yes |
| Ack actor and time | Yes |
| Step recipients | Yes |
| Delivery summary | Yes |
| Own device delivery detail | Yes |
| Provider diagnostics | No |
| Raw event payload | No |
| Source secret | Only at creation or rotation |
| Configuration audit view | Deferred |

Responder is an assignment. In the MVP every workspace member may configure the
schedule, acknowledge, resolve, and view the page timeline.

## 8. Idempotency

- Repeated acknowledgement returns the existing result.
- No duplicate acknowledgement notification.
- Repeated resolve returns the existing result.
- Acknowledge and resolve race leaves one final state.
- Notification retry must not create another page event.

## 9. Delivery failure

If acknowledgement update does not reach a paged responder:

- Page remains acknowledged.
- Failure appears in delivery history.
- Do not retry as a paging event.
- Do not reopen escalation.
- Support can inspect delivery state.

## 10. Product acceptance scenarios

1. Primary acknowledges before delay. Secondary receives no acknowledgement push.
2. Primary fails to acknowledge. Secondary is paged and acknowledges. Primary
   receives a normal acknowledgement update.
3. Secondary is paged. Primary acknowledges from dashboard. Secondary receives a
   normal acknowledgement update.
4. Non-responder acknowledges. All paged responders receive a normal update.
5. Acknowledgement update does not bypass DND.
6. Two acknowledgements produce one actor and one update.
7. Acknowledgement after source resolve is a no-op.
8. Page timeline shows actor, time, and surface.
9. Audit log shows acknowledgement after page resolve.
10. Current roster mismatch is visible without changing page history.

## 11. Deferred options

Not in MVP:

- Acknowledgement push to unpaged members.
- Unpaged-member digest.
- Per-user acknowledgement notification settings.
- Hiding page title from lock screen.
- Delegated source-owner role.
- Role-based permissions and on-call API scopes.
- Audit export.

Open:

- Audit retention period.
- Plan-level variation for raw payload access.

## 12. Next planning step

Permissions are deferred to [`11-permissions.md`](./11-permissions.md). The MVP
uses workspace membership only.

Next: close device readiness in
[`12-device-readiness.md`](./12-device-readiness.md), then login and the dashboard
access path.
