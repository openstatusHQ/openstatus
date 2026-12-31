> Consolidated into [ON-CALL-MVP-PLAN.md](./ON-CALL-MVP-PLAN.md). This file is kept for history.

# 02 — Schedule calendar

**Status:** Draft
**Depends on:** [`01-mvp-scope.md`](./01-mvp-scope.md)
**Next:** [`03-event-sources.md`](./03-event-sources.md)

## 1. Decision

User-defined shifts replace automatic rotation order.

A shift is the source of truth for who is on call. No hidden cycle, anchor week,
participant ring, or computed next responder.

## 2. Shift model

Each shift has:

- Schedule.
- Start date and local time.
- End date and local time.
- Primary responder.
- Secondary responder, optional.

The schedule owns one IANA timezone. All shift times are entered and displayed in
that timezone.

Shift boundaries are exact. New shift owns its start instant. Previous shift
stops at that same instant.

## 3. Coverage rule

At any instant, exactly one shift should cover the team.

- Overlapping shifts are rejected.
- Missing coverage is allowed with a visible warning.
- Missing secondary is allowed with a visible warning.
- Primary and secondary cannot be the same person.
- Responders must be workspace members.
- An unready responder is allowed with a visible warning and confirmed save.
- Shift start must be before shift end.
- A shift cannot start or end in the past when created.

## 4. Recurrence

MVP recurrence applies to one shift series at a time.

Patterns:

- One time.
- Every day.
- Selected weekdays.
- Every N weeks.
- End on a chosen date.

Each series has one start time, one duration, primary, secondary, and end date.

Generated occurrences are real dated shifts. They appear in the calendar and can
be inspected individually.

## 5. Three-person rotation without hidden order

A three-week rotation is expressed as three independent series:

| Series | Cadence | Primary | Secondary |
| --- | --- | --- | --- |
| A | Every 3 weeks | Ana | Rui |
| B | Every 3 weeks, one week later | Rui | Mei |
| C | Every 3 weeks, two weeks later | Mei | Ana |

User chooses the dates and assignments. No system order is inferred.

Repeating rotation blocks are deferred until partners request them.

## 6. Editing rules

Edits offer:

- This shift only.
- This shift and future occurrences.
- Entire series.

Rules:

- Past shifts are immutable.
- Current shift cannot be silently rewritten.
- Immediate current-shift change uses override.
- This-shift-only edit creates an exception.
- This-and-future edit starts a new series from the selected occurrence.
- Entire-series edit affects future occurrences only.
- Audit records create, edit, cancel, and exception actions.

## 7. Exceptions

A user may:

- Change primary or secondary for one occurrence.
- Change start or end for one occurrence.
- Cancel one occurrence.
- Restore the occurrence to its series value.
- See an exception marker in calendar and list.

## 8. Conflict handling

Before saving any one-time shift or series:

- Check overlap against all existing shifts.
- Check duplicate occurrences.
- Check current and future coverage gaps.
- Check missing secondary.
- Check primary and secondary are different people.
- Reject overlaps and same-person assignments.
- Warn on gaps and missing secondary.

Overlap result must name conflicting shifts and affected dates.

## 9. Overrides and self-removal

Override replaces a role for a window without editing the shift.

- Targets primary or secondary.
- Has explicit start and end.
- Overlaps on same role are rejected.
- Different roles may overlap.
- Override wins over shift assignment.
- Override expiry restores shift assignment.
- Override may cross a shift boundary and remains active for its role.

Saturday 14:00–18:00:

| Role | Person | Source |
| --- | --- | --- |
| Primary | Mei | Override |
| Secondary | Rui | Shift |
| Off | Ana | Shift displaced |

At 18:00, Mei override expires and Ana returns.

Self-removal uses the same override path, but only after checking another
engineer covers the entire requested window.

## 10. Preview

- Four-week calendar is the default preview.
- Calendar shows shift, primary, secondary, override, gap, and exception state.
- Week and list views share the same data.
- No separate preview calculation path.

## 11. Acceptance scenarios

1. Create one exact dated shift.
2. Create weekly shift series with an end date.
3. Create every-three-week series.
4. Four-week preview shows all expected occurrences.
5. Edit one occurrence; others unchanged.
6. Edit this and future; past unchanged.
7. Cancel one occurrence; gap warning appears.
8. Overlap rejected with conflicting shift named.
9. Duplicate occurrence handled without duplication.
10. Current shift cannot be silently changed.
11. Mei override makes Mei primary and keeps Rui secondary.
12. Override expiry restores Ana.
13. Missing secondary warning is visible.
14. Daylight saving preserves chosen local start and end time.
