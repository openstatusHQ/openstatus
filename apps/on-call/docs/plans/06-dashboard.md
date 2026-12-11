> Consolidated into [ON-CALL-MVP-PLAN.md](./ON-CALL-MVP-PLAN.md). This file is kept for history.

# 06 — Dashboard

**Status:** Draft
**Depends on:** [`02-schedule-calendar.md`](./02-schedule-calendar.md), [`03-event-sources.md`](./03-event-sources.md), [`04-escalation-pages.md`](./04-escalation-pages.md)
**Next:** [`07-delivery-plan.md`](./07-delivery-plan.md)

## 1. Priority

Dashboard is lower priority than receiving and acknowledging pages, but setup
cannot be done without it.

First dashboard job: let a member configure a shift and event source. Second job:
let the team see and acknowledge live pages.

## 2. Screens

### 2.1 Overview — `/on-call`

Answers:

- Who is primary now?
- Who is secondary now?
- Is any active override in effect?
- Are there open pages?
- Is coverage or device readiness incomplete?

Shows:

- Current primary.
- Current secondary.
- Shift end time.
- Device readiness and DND state.
- Active override sentence.
- Open pages with acknowledge action.
- Warnings for gaps, missing secondary, and unreachable responders.

### 2.2 Shift calendar

- Four-week calendar.
- Week and list display.
- Primary and secondary per shift.
- Override and exception markers.
- Readiness badge per responder.
- Unready responder warning and confirmed save.
- Gap and overlap warnings.
- Create one-time shift.
- Create recurring shift series.
- Edit this shift, this and future, entire series.
- Cancel occurrence.
- Duplicate shift or week.

### 2.3 Event sources

- Source list with status and last event.
- Create Generic Webhook source.
- Show endpoint and signing secret once.
- Send sample event.
- Preview parsed action, alert identity, severity, title, and summary.
- Map fields.
- Map provider severity values.
- Configure severity routes and default route.
- Send test page.
- Activate or disable.
- Block activation when the workspace has no Ready device.
- Rotate or revoke secret.
- View event and error log.

### 2.4 Page list

- Open pages first.
- Resolved pages after.
- Each row shows severity, title, source, primary, age, and state.
- Acknowledge action available on live row.

### 2.5 Page detail

- Source and alert identity.
- Severity.
- Title and summary.
- Timeline: event received, page created, primary paged, secondary paged,
  delivery failures, acknowledgement, resolve.
- Current primary and secondary.
- Active override.
- Acknowledge and resolve actions.
- Who acknowledged and when.
- Delivery and receipt state.
- Unreachable step and escalation reason.

### 2.6 Self-removal

- Request one to four hours.
- Check cover for whole window.
- Show covering responder.
- Block with explanation when cover is incomplete.
- Create override on success.
- Confirm cover and result before save.

## 3. Out of scope

- OpenStatus monitor attachment.
- Team routing rules.
- Cross-source correlation.
- Multiple schedules.
- Provider-specific integration setup.
- Billing.
- Full incident management.

## 4. Required states

Every screen needs:

- Loading.
- Empty.
- Error.
- Session expired.
- Coverage gap.
- Missing secondary.
- Missing device.
- Limited readiness.
- Unreachable responder.
- DND not granted.
- No source configured.
- Disabled source.
- Failed event parse.
- Duplicate event.
- Active override.
- Resolved page.

## 5. Acceptance scenarios

1. A member creates one-time shift.
2. A member creates recurring shift.
3. Calendar shows four weeks and exceptions.
4. A member creates webhook source and previews sample.
5. A member configures severity route.
6. A member sends test page and sees success.
7. Overview shows current primary and secondary.
8. Open page can be acknowledged from row.
9. Page detail shows actor and time.
10. Self-removal blocked when cover is partial.
11. Self-removal succeeds with full cover.
12. Coverage and device warnings are visible before an incident.
