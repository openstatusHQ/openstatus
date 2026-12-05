> Consolidated into [ON-CALL-MVP-PLAN.md](./ON-CALL-MVP-PLAN.md). This file is kept for history.

# 01 — MVP scope

**Status:** Draft
**Depends on:** [`00-product-brief.md`](./00-product-brief.md)
**Next:** [`02-schedule-calendar.md`](./02-schedule-calendar.md)

## 1. MVP capabilities

1. One team schedule.
2. User-defined dated shifts with primary and secondary responders.
3. Shift recurrence and per-occurrence exceptions.
4. Role overrides for a date and time window.
5. Short self-removal with full-cover check.
6. Generic signed webhook event sources.
7. Source severity mapping and routing.
8. Escalation from primary to secondary.
9. Page acknowledgement from dashboard and notification.
10. Native push through the Expo app, including Do Not Disturb bypass.

## 2. Required surfaces

### Dashboard

- Current primary and secondary.
- Shift calendar with four-week preview.
- Create and edit dated or recurring shifts.
- Event-source list and setup.
- Page list and page detail.
- Acknowledgement.
- Self-removal.
- Missing coverage and delivery warnings.

### Mobile app

- Sign in through the dashboard browser handoff.
- Hold an opaque device token in SecureStore.
- Register device.
- Grant notification permission.
- Grant Android Do Not Disturb access.
- Receive a test page.
- Receive a real page.
- Acknowledge from notification.
- Show current notification and DND state.

### Server

- Receive and persist generic webhook events.
- Normalise, deduplicate, and route events.
- Resolve the active shift and role.
- Run escalation.
- Send push and record delivery state.
- Verify device tokens and enforce workspace membership.
- Emit audit history.

## 3. Explicit exclusions

- OpenStatus monitor event adapter.
- Provider-specific adapters.
- OAuth connections to monitoring tools.
- Cross-source alert merging.
- Service-name or label routing.
- Team routing and follow-the-sun.
- Email, Slack, SMS, and voice paging.
- On-call swaps and multi-day leave.
- Repeating rotation blocks.
- Automatic incident creation.
- Public API or Terraform provider.
- Role-based on-call permissions and on-call API scopes.
- Raw event payload viewer.
- Billing enforcement.

## 4. Scope assumptions

- One workspace represents one on-call team in the MVP.
- One schedule is active per team.
- A shift has one primary and at most one secondary.
- The primary can be paged immediately.
- The secondary can be paged after the escalation delay.
- Third and later responders are not paged in the MVP.
- Events from different source instances are not correlated.
- Source events may open, update, or resolve an alert.
- A page can also be resolved manually.
- Any workspace member may configure on-call, acknowledge, and resolve.
- A source secret is shown once at creation or rotation and never returned again.
- Raw event payloads are not displayed in the MVP.
- Readiness warns on an unready responder. It does not block a shift save.

## 5. MVP success conditions

1. A design partner configured a real external webhook without engineering help.
2. A real critical event reached a phone with Do Not Disturb enabled.
3. Primary did not acknowledge; secondary was paged.
4. A responder acknowledged from the notification.
5. Dashboard showed actor and acknowledgement time.
6. A role override routed pages correctly for its window.
7. Expired override restored the original shift assignment.
8. A coverage gap was visible before it caused a missed page.
9. No duplicate page was created by repeated source delivery.
10. A service restart did not lose a persisted event or escalation.
11. A terminal delivery failure escalated without waiting the full delay.
12. Source activation was blocked while the workspace had no Ready device.

## 6. First demo

The first demo is not a rotation calculator or a database walkthrough.

It is:

```text
Create source -> send real payload -> page real phone -> acknowledge ->
dashboard shows person and time
```

Everything before that is preparation. Everything after it expands reliability
or usability.
