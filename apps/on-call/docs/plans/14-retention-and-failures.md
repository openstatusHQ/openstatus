> Consolidated into [ON-CALL-MVP-PLAN.md](./ON-CALL-MVP-PLAN.md). This file is kept for history.

# 14 — Retention and failure handling (open)

**Status:** Draft — open questions, senior sign-off required
**Depends on:** [`03-event-sources.md`](./03-event-sources.md), [`13-identity-and-access.md`](./13-identity-and-access.md)
**Owner:** Senior platform engineer, named before beta
**Next:** Senior review, then delivery owners and capacity

## 1. Purpose

This plan is deliberately not locked. Retention durations, failure thresholds,
and response codes carry legal, security, and support consequences. They need a
senior decision, not a default chosen during implementation.

The structure below is ready. The numbers and a few behaviours are open.

## 2. Data classes

| Class | Example | Sensitivity |
| --- | --- | --- |
| Raw webhook payload | Full provider JSON | Highest. May contain PII, hostnames, secrets |
| Normalized event | Action, severity, title, summary, time | Medium |
| Parse failure record | Reason, source, time, payload hash | Low, if no body is kept |
| Page, step, delivery history | Who was paged, when, delivery result | Medium. Names and times |
| Audit log | Configuration and page actions | Medium |
| Dedupe identity | Provider event id hash | Low |
| Device token | Hashed token, device metadata | High if leaked |
| Deleted workspace | All of the above | Highest during the deletion window |

## 3. Retention options

Three coherent postures. None is locked.

| Data | A — Minimal | B — Balanced | C — Long |
| --- | --- | --- | --- |
| Raw payload | Do not store | 7 days | 30 days |
| Normalized event | 30 days | 90 days | 365 days |
| Parse failure record | 7 days | 30 days | 90 days |
| Page, step, delivery | 30 days | 90 days | 365 days |
| Audit log | 90 days | 180 days | 365 days |
| Dedupe identity | 7 days | 30 days | 30 days |
| Revoked device token | 7 days | 30 days | 90 days |
| Deleted workspace | 30 days | 30 days | 30 days |

Tradeoffs:

- **A** minimizes exposure and storage. It weakens debugging and partner history.
- **B** covers a full quarter and every realistic sender retry window.
- **C** gives long history. It raises cost and the blast radius of any data
  exposure.

## 4. Proposed baseline

Balanced, with conditions:

- Raw payload stays off by default. Turn it on only if support needs it.
- Raw payload is never displayed in the MVP, even when stored.
- Every class has one purge rule and one owner.
- Per-plan retention stays out of the MVP.

This is a recommendation for the senior review. It is not locked.

## 5. Invalid event taxonomy

| Case | Result | Stored | Page |
| --- | --- | --- | --- |
| Missing or bad signature | 401 | Auth failure count | No |
| Timestamp outside window | 401 | Replay count | No |
| Body over limit | 413 | Metadata only | No |
| Valid signature, bad JSON | 400 | Parse failure row | No |
| Valid JSON, missing required field | 400 | Parse failure row | No |
| Unknown event action | 400 | Parse failure row | No |
| Unknown severity | Accepted | Warning on event | Per fallback route |
| Resolve with no matching alert | Accepted | Unmatched record | No |
| Duplicate event id | 200 | None new | No second effect |
| Disabled source | Open | Rejected count | No |
| Rate limit exceeded | 429 | Rate limit count | No |

## 6. Degraded source

A source becomes degraded after repeated failures.

Open choices:

- Threshold: 3, 5, or 10 failures.
- Window: 5, 10, or 30 minutes.
- Counter scope: per source instance, or per source and failure kind.
- Clearing: next accepted event, or a manual reset.
- Notification: in-product only, or email to the source owner.

Recommendation: five failures in ten minutes per source instance, auto-clear on
the next accepted event, in-product only for the MVP.

## 7. Disabled source response

| Response | Meaning | Effect on sender |
| --- | --- | --- |
| 200 | Accepted and ignored | Sender keeps sending forever |
| 404 | No such source | Sender may disable the integration |
| 410 | Source gone or disabled | Sender should stop sending |

Recommendation: 410 for a disabled source, 401 for a bad credential. A disabled
source is not an authentication failure.

## 8. Purge mechanics

- Daily purge job in the on-call service.
- Work in batches so one run cannot lock the database.
- Idempotent by construction: delete by age and class.
- A lease or claim prevents two purge runs overlapping.
- Every purge writes one system audit row with counts per class.
- Health reports the last successful purge and the rows removed.
- A failed purge is a health warning, not a silent log line.
- Support can count expired rows without deleting them.

## 9. Security and compliance

- Raw payload may contain third-party secrets and personal data.
- Encrypt raw payload at rest if it is stored at all.
- Support access to stored payloads is logged.
- Retention applies to backups too. State the backup expiry window.
- Workspace deletion starts a 30-day clock. State what survives and why.
- Legal hold is out of scope for the MVP. Say so explicitly.
- A partner data-processing agreement must state the chosen windows.

## 10. Open questions

| # | Question | Needed before | Options | Recommendation |
| --- | --- | --- | --- | --- |
| 1 | Which retention posture? | Beta | A, B, C | B |
| 2 | Is raw payload stored at all? | Ingestion build | Never, 7 days, 30 days | Never in MVP |
| 3 | Does a parse failure keep any body? | Ingestion build | None, redacted excerpt, full body | None |
| 4 | Degraded threshold and window? | Beta | 3/5/10 failures in 5/10/30 minutes | 5 in 10 minutes |
| 5 | Does degraded clear automatically? | Beta | Next accepted event, manual reset | Next accepted event |
| 6 | Disabled source status code? | Source API | 200, 404, 410 | 410 |
| 7 | Per-plan retention override? | Public launch | MVP, post-MVP | Post-MVP |
| 8 | Audit retention? | Beta | 90, 180, 365 days | 180 days |
| 9 | Backup expiry window? | Beta | 7, 30, 90 days | 30 days |
| 10 | Legal hold support? | Public launch | Now, later, never | Never in MVP |
| 11 | Who signs off? | Before beta | Senior platform engineer alone, plus security | Both |

## 11. Acceptance scenarios

1. Each data class disappears at its configured age.
2. Purge never deletes a row younger than its class window.
3. Purge audit row lists counts per class.
4. A failed purge appears in health.
5. Raw payload is absent when storage is disabled.
6. Parse failure keeps no body when configured that way.
7. Five failures in ten minutes mark a source degraded.
8. The next accepted event clears degraded.
9. Disabled source returns 410 and does not page.
10. Bad credential returns 401 and does not page.
11. Disabled source is not counted as an auth failure.
12. Workspace deletion removes rows inside the deletion window.
13. Support can count expired rows without deleting them.

## 12. Next step

Senior review closes questions 1 to 11 and records the chosen posture in one
place. Hosting and deployment stay deferred until a deploy is required.

No delivery owners and no capacity are assigned. Work proceeds by dependency and
evidence. Do not attach dates until ownership exists.
