> Consolidated into [ON-CALL-MVP-PLAN.md](./ON-CALL-MVP-PLAN.md). This file is kept for history.

# 08 — Design-partner beta

**Status:** Draft
**Depends on:** [`07-delivery-plan.md`](./07-delivery-plan.md)
**Next:** [`09-decisions-and-risks.md`](./09-decisions-and-risks.md)

## 1. Partner profile

5 to 10 teams:

- 3 to 15 engineers.
- Production services.
- Existing monitoring system that can send webhooks.
- Real on-call pain.
- No dedicated reliability team.
- At least one part-time Android user.
- Able to commit responders to installing the app.

## 2. Recruitment pipeline

Target by first dogfood:

- 12 conversations.
- 8 teams interested.
- 5 committed.
- 3 real payload samples received.
- 1 Android-heavy team confirmed.

Every partner names:

- Primary contact.
- Engineering owner for setup.
- Responders.
- Devices and platforms.
- Monitoring sources.
- A test window for fire drills.

## 3. Commitment

Partner agrees to:

- Install app on every responder phone.
- Grant notification and DND permissions.
- Configure at least one real event source.
- Run onboarding test page.
- Run one escalation and one DND drill.
- Report missed, late, duplicate, or false pages.
- Join a weekly 20-minute check-in for two weeks.

## 4. Onboarding flow

1. Create workspace and schedule.
2. Add responders.
3. Install app on each phone.
4. Verify notifications and DND.
5. Confirm each responder shows Ready.
6. Create Generic Webhook source.
7. Send sample payload and confirm parsing.
8. Map severity and route.
9. Send test page.
10. Acknowledge test page.
11. Run a planned escalation drill.
12. Run one week of real coverage.

## 5. Fire drills

Before beta exit, each partner completes:

- Real source event opens page.
- Primary drains delay; secondary paged.
- Responder acknowledges from notification.
- Acknowledge actor shown on dashboard.
- Duplicate payload creates one page.
- Resolve closes correct page.
- DND-enabled phone alerts.
- Unreachable primary escalates immediately.
- Partial-cover self-removal blocked.
- Full-cover self-removal succeeds.

## 6. Metrics

Instrument from first partner:

- Source setup completion rate.
- Time to configure first source.
- Events accepted and rejected.
- Pages created per partner.
- Delivery success rate.
- Receipt failure rate.
- Time from event to first acknowledgement.
- Escalation rate.
- False-page rate.
- Responders without reachable devices.
- Shifts saved with an unready responder.
- Terminal delivery failures.
- Coverage gaps.
- Partner willingness to continue.

Targets:

- Delivery success above 99 percent.
- No missed page caused by product.
- At least five partners complete a full week.
- At least one real incident handled end to end.

## 7. Support

During beta:

- Named support owner and escalation path.
- Response target for missed page.
- Access to delivery and event logs.
- Known fallback when push fails.
- Beta pause condition.
- Incident review after every missed page.
- Permission troubleshooting guide.
- App installation guide.

A missed page is a trust incident, not a normal support ticket.

## 8. Feedback loop

Weekly:

- What caused noise?
- Was setup confusing?
- Did page wake you?
- Was context enough?
- Did acknowledgement feel instant?
- What source integration is missing?
- What would make you stop using it?

Record requests. Do not add scope during beta without explicit cut.

## 9. Exit gates

- Five partners complete one week with working coverage.
- Delivery above 99 percent.
- No missed page caused by product.
- At least one real incident handled.
- Source setup works without engineering help.
- Android and iOS DND paths both validated.
- Support runbook exercised.
- Open decisions either closed or explicitly accepted.

## 10. Post-beta decision

Choose one:

- Continue to public beta.
- Run a longer private beta.
- Fix delivery reliability first.
- Expand source integrations first.
- Stop if missed pages remain caused by product.
