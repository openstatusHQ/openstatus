> Consolidated into [ON-CALL-MVP-PLAN.md](./ON-CALL-MVP-PLAN.md). This file is kept for history.

# 12 — Device readiness

**Status:** Draft
**Depends on:** [`05-mobile-and-push.md`](./05-mobile-and-push.md), [`04-escalation-pages.md`](./04-escalation-pages.md)
**Next:** [`13-identity-and-access.md`](./13-identity-and-access.md)

## 1. Decision

Readiness answers one question: can this person receive a page on a device right
now?

It is computed live from device rows, permission state, token state, and delivery
history. It is never stored as a boolean on the user or the shift.

Readiness is a warning and a routing fact. It is not a permission and it does not
rewrite a shift.

## 2. Readiness levels

| Level | Meaning |
| --- | --- |
| Ready | At least one device registered, notification permission granted, required platform DND access granted, token accepted by the provider, and one test page delivered and acknowledged |
| Limited | Device registered but the DND bypass is incomplete, or iOS is on Time Sensitive only |
| Unreachable | No device, notification permission denied, token rejected, or every recent delivery failed |
| Unknown | Device has not reported state within the stale threshold |

A user with several devices is Ready when any one device is Ready.

Registration alone is never Ready.

## 3. Confirmed thresholds

- Stale threshold: 30 days without a device state report.
- Transient push errors retry three times within 30 seconds.
- After the retry window, the delivery is terminal.
- A terminal failure for every device of a step escalates immediately.
- Source activation is blocked when the workspace has zero Ready devices.
- iOS Limited readiness is accepted for the beta.

## 4. Schedule rules

1. A responder must be a workspace member.
2. Primary and secondary must be different people.
3. Saving a shift with a Limited, Unreachable, or Unknown responder shows a
   warning.
4. Saving with an unready responder requires explicit confirmation.
5. The confirmation is recorded with a readiness snapshot.
6. The calendar shows a readiness badge for each responder.
7. The overview shows coverage risk for the current shift.
8. Readiness never edits, blocks, or silently rewrites the shift itself.

A user without a device may still be placed on a shift. The product warns; it
does not decide staffing for the team.

## 5. Escalation rules

1. A step resolves the current roster at fire time.
2. If the target has no reachable device, record an unreachable step and escalate
   to the next step immediately.
3. Do not wait the five-minute acknowledgement delay for a device that cannot
   receive anything.
4. Transient errors retry three times within 30 seconds.
5. Accepted delivery without acknowledgement keeps the normal five-minute delay.
6. A terminal failure for every device of a step counts as no acknowledgement.
7. If no secondary exists, keep the page open with a visible unreachable warning.
8. Device changes affect the next step only. Fired steps stay immutable.
9. No fallback channel exists in the MVP.

## 6. Source activation

- Blocked when the workspace has zero Ready devices.
- Allowed with at least one Ready device in the workspace.
- Warns when an upcoming shift has an unready responder.
- Warning does not block activation.

## 7. Visibility

| Surface | Shows |
| --- | --- |
| Mobile onboarding | Permission state, DND state, test result, readiness level in words |
| Device settings | Last successful delivery, token state, revoke action |
| Dashboard overview | Current shift readiness and unready responder names |
| Shift calendar | Readiness badge per responder |
| Page timeline | Unreachable step, retry attempts, terminal failure, escalation reason |
| Configuration audit | Readiness snapshot at shift save and source activation |

## 8. Push-only limit

Readiness cannot guarantee a wake-up. A phone may be off, offline, or out of
battery.

State this in the product. Page detail shows delivery attempts, not assumed
receipt.

## 9. Acceptance scenarios

1. Save shift with ready responders. No warning.
2. Save shift with a responder who has no device. Warning plus confirm.
3. Confirmed save records a readiness snapshot.
4. Calendar shows a badge for each responder.
5. Primary has no device. Step is recorded unreachable and secondary is paged
   immediately.
6. Primary delivery fails terminally. Secondary is paged before five minutes.
7. Primary delivery is accepted but unacknowledged. Five-minute delay applies.
8. Transient error retries three times, then escalates.
9. Device revoked mid-shift. Next step uses the new state; fired step unchanged.
10. No secondary and no reachable primary. Page stays open with a visible warning.
11. Source activation blocked with zero Ready devices.
12. Source activation succeeds with one Ready device.
13. iOS with Time Sensitive only shows Limited, not Ready.
14. Android without DND access shows Limited, not Ready.
15. Device stale beyond 30 days shows Unknown, not Ready.
16. Registration without notification permission never shows Ready.

## 10. Deferred

- Readiness-based shift blocking.
- Automatic replacement responder suggestion.
- Per-device paging preference.
- Readiness history graph.
- Secondary fallback when no device is reachable.
