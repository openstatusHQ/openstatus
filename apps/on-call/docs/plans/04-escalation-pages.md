> Consolidated into [ON-CALL-MVP-PLAN.md](./ON-CALL-MVP-PLAN.md). This file is kept for history.

# 04 — Escalation, pages, acknowledgement

**Status:** Draft
**Depends on:** [`02-schedule-calendar.md`](./02-schedule-calendar.md), [`03-event-sources.md`](./03-event-sources.md)
**Next:** [`05-mobile-and-push.md`](./05-mobile-and-push.md)

## 1. Flow

```text
Event -> severity route -> escalation policy -> active shift ->
primary page -> delay -> secondary page -> acknowledgement or resolve
```

## 2. Severity route

- Severity belongs to incoming event.
- Route maps severity to escalation policy or no-page action.
- Default route is required.
- Unknown severity uses source fallback.
- Severity does not alter schedule.

## 3. Escalation policy

MVP policy shape:

1. Page active shift primary immediately.
2. Wait escalation delay.
3. Page active shift secondary if still unacknowledged.
4. Stop after secondary.

Default delay: five minutes. Whether it is fixed or configurable remains open.

Third and later responders are not paged in MVP.

Device readiness changes the wait, not the step order.

- If the target has no reachable device, record an unreachable step and escalate
  immediately.
- Transient push errors retry three times within 30 seconds before the step is
  terminal.
- Accepted delivery without acknowledgement keeps the five-minute delay.
- A terminal failure for every device of a step counts as no acknowledgement.
- With no secondary, keep the page open and show the unreachable warning.

Readiness is defined in [`12-device-readiness.md`](./12-device-readiness.md).

## 4. Golden path

- Ana primary, Rui secondary.
- Critical event pages Ana.
- Five minutes pass without acknowledgement.
- Rui is paged.
- Rui acknowledges.
- Escalation stops.
- Page shows Rui and acknowledgement time.

Saturday 14:00–18:00:

- Mei primary through override.
- Rui secondary from shift.
- Event pages Mei, then Rui.
- At 18:00, override expires. Ana returns.

## 5. Page states

Use three page states:

- **Triggered:** page exists and is not acknowledged or resolved.
- **Acknowledged:** named person has taken ownership.
- **Resolved:** source resolved or user resolved.

Delivery and escalation are recorded as separate facts, not page states.

Rules:

- Acknowledging stops escalation.
- Any workspace member may acknowledge.
- Acknowledgement records actor, time, and surface.
- Acknowledgement while resolved does not reopen.
- Resolve records actor when manual.
- Source resolve remains idempotent.
- Page history keeps every event and fired step.

## 6. Awareness

When paged, responder needs:

- Source.
- Severity.
- Title.
- Optional summary.
- Current step.
- Primary and secondary.
- Time to next escalation.
- Acknowledgement action.

After acknowledgement, team needs to see:

- Who acknowledged.
- When.
- What they acknowledged.

Notification recipients and audit visibility are defined in
[`10-acknowledgement-awareness.md`](./10-acknowledgement-awareness.md).

## 7. Page creation

A page is created when:

- Event action is open.
- Source is enabled.
- Route action is page.
- Event is not duplicate.
- Alert is not already open.

A page is not created when:

- Source is disabled.
- Event is invalid.
- Event is duplicate.
- Route says do not page.
- Alert already has an open page.
- Source instance cannot be authenticated.

## 8. Resolve and reopen

- Source resolve closes matching page.
- Manual resolve records actor.
- A known alert may reopen after resolve as a new page occurrence.
- Repeated resolve does not change a resolved page.
- Source update after resolve does not reopen automatically.

## 9. Active-page boundary rules

Locked for MVP:

- Resolve active shift and override at the moment each step fires.
- Store the paged person as an immutable step snapshot.
- Shift handoff does not automatically page or reassign an active page.
- Override start does not automatically page or reassign an active page.
- Override expiry does not automatically page or reassign an active page.
- The next escalation step uses the roster active at that step's fire time.
- No active shift at step time records an uncovered step, pages nobody, and
  leaves the page open.
- New coverage does not automatically page an existing open page.
- Manual page handoff is deferred beyond MVP.

Example:

- 08:58: Ana paged as primary.
- 09:00: shift handoff.
- 09:03: no acknowledgement. The secondary active at 09:03 is paged.
- Ana remains recorded as the first recipient.
- The new shift owns the next step, not the fired step.

If a source severity update is allowed during an active page, the provisional
rule remains: record the change and do not reroute or restart escalation.

## 10. Acceptance scenarios

1. Critical event pages primary.
2. No acknowledgement after delay pages secondary.
3. Acknowledgement before delay prevents secondary page.
4. Acknowledgement stops further escalation.
5. Two concurrent acknowledgements produce one recorded actor.
6. Source resolve closes page.
7. Manual resolve records actor.
8. Reopen after resolve creates new page.
9. Duplicate open does not create second page.
10. Update does not create second page.
11. Page history shows source, severity, steps, deliveries, and acknowledgement.
12. Restart during escalation resumes from persisted state.
13. Handoff between steps pages the secondary active at step fire time.
14. Override start during unacknowledged page does not automatically repage.
15. Override expiry during unacknowledged page does not automatically repage.
16. No active shift at step records uncovered without sending a page.
17. Acknowledgement after resolve does not reopen or overwrite the resolved page.
