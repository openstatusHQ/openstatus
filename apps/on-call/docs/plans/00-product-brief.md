> Consolidated into [ON-CALL-MVP-PLAN.md](./ON-CALL-MVP-PLAN.md). This file is kept for history.

# 00 — Product brief

**Status:** Draft
**Depends on:** Nothing
**Next:** [`01-mvp-scope.md`](./01-mvp-scope.md)

## 1. Problem

Small engineering teams receive alerts but do not know who must act, when to
escalate, or whether a human took ownership.

Existing alert channels notify a group. They do not create accountable on-call
coverage.

## 2. Target user

- Small team, roughly 3 to 15 engineers.
- Already runs production services and monitoring.
- Has no dedicated reliability staff.
- Needs one rotation, not enterprise scheduling.
- Uses an external monitoring system that can send webhooks.

## 3. Product promise

A small team can define who is on call, receive alerts from their monitoring
systems, wake the right person, and see who acknowledged.

## 4. Canonical journey

1. A team member creates one team schedule.
2. The member creates dated shifts with primary and secondary responders.
3. The member creates a signing secret for an external event source.
4. A monitoring system sends a critical event.
5. On-call receives the event, selects severity, and pages the primary.
6. Primary does not acknowledge within five minutes.
7. On-call pages the secondary.
8. A responder acknowledges from the notification or dashboard.
9. Escalation stops. The page shows actor and time.
10. The source resolves the alert, or someone resolves the page manually.

## 5. Golden path scenario

Ana is primary this week. Rui is secondary. A critical event pages Ana. No
acknowledgement after five minutes pages Rui. Mei replaces Ana on Saturday from
14:00 to 18:00. Rui remains secondary. During that window, critical events page
Mei, then Rui. At 18:00, Ana returns. The page records who acknowledged and when.

This scenario is the primary acceptance test for the MVP.

## 6. Product principles

1. **Explicit over inferred.** User chooses shifts, dates, times, and responders.
2. **One accountable owner.** Every shift has a primary. Secondary is backup.
3. **The page is not delivered until a phone receives it.** Delivery state must
   be visible.
4. **Acknowledgement is proof.** A page without a named human is still open.
5. **No silent gaps.** Missing coverage is visible before an incident.
6. **Push only.** No email, Slack, SMS, or voice fallback in the MVP.
7. **One team.** No team routing, service rules, or cross-team handoff.
8. **Small surface.** Every screen must support the golden path.

## 7. User roles

- **Member:** may configure the schedule and sources, acknowledge, and resolve.
- **Responder:** a member assigned as primary or secondary for a shift.
- **Source owner:** deferred. In the MVP any member may manage a source.

The MVP uses workspace membership as the only gate. Owner, admin, and member
permission rules are future scope in
[`11-permissions.md`](./11-permissions.md).

## 8. Success definition

A design partner's engineer, with the phone face down and Do Not Disturb on, is
woken by a page, acknowledges from the notification, and the team sees who has
the page.

## 9. Non-goals

- Multiple teams.
- Multiple schedules per team.
- OpenStatus monitors as an on-call source.
- Named vendor integrations.
- Cross-source alert correlation.
- Email, Slack, SMS, or voice paging.
- Automatic incident creation.
- On-call pay, swaps, or multi-day leave.
