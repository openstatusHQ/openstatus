> Consolidated into [ON-CALL-MVP-PLAN.md](./ON-CALL-MVP-PLAN.md). This file is kept for history.

# 09 — Decisions and risks

**Status:** Draft
**Depends on:** All prior plan files
**Next:** [`13-identity-and-access.md`](./13-identity-and-access.md)

## 1. Locked decisions

| Decision | Choice |
| --- | --- |
| Team model | One team, one schedule in MVP |
| Shift model | User-defined start, end, primary, secondary |
| Rotation order | No hidden order; user-authored shift series |
| Recurrence unit | One shift series at a time |
| Rotation blocks | Deferred |
| Primary escalation | Page immediately |
| Secondary escalation | Page after delay |
| Default delay | Five minutes |
| Page roles | Primary and secondary only in MVP |
| MVP source | Generic signed webhook |
| OpenStatus monitors | Excluded from MVP on-call |
| Source instances | Multiple per workspace |
| Cross-source correlation | Not in MVP |
| Paging channel | Native push only |
| Acknowledgement | Any workspace member |
| Actor visibility | Page records who acknowledged and when |
| Override scope | Replaces role for window, does not edit shift |
| Self-removal | Allowed only with entire-window cover |
| Golden path | Ana primary, Rui secondary, Mei override, actor shown |
| Active page targeting | Resolve shift and override when each step fires |
| Fired step | Immutable recipient snapshot |
| Shift or override transition | No automatic page transfer or repage |
| No active coverage at step | Record uncovered, page nobody, keep page open |
| Acknowledgement versus resolve | Both facts persist; resolve never reopens; late ack is no-op |
| Severity update on active page | Record only; no reroute during MVP |
| Ack update recipients | Successfully paged responders except actor |
| Ack update priority | Normal; no DND bypass |
| Ack update content | Actor, page title, time, link; no payload |
| Acknowledgement push to unpaged members | Not in MVP |
| Page visibility | All workspace members see actor, time, and delivery summary |
| MVP access | Workspace membership only; no on-call role matrix |
| On-call API scopes | Deferred to future scope |
| Source secret visibility | Shown once at creation or rotation; never returned after |
| Raw payload | Not displayed in MVP |
| Delivery diagnostics | Summary in MVP; provider-level detail deferred |
| Readiness | Computed live; never stored as a flag |
| Unready responder | Warn and require confirmation; never block shift save |
| Stale device | Unknown after 30 days without state |
| Push retry | Three attempts within 30 seconds, then terminal |
| Terminal device failure | Escalate immediately without waiting the delay |
| Source activation gate | Blocked with zero Ready devices in workspace |
| iOS readiness ceiling | Time Sensitive only counts as Limited |
| Identity source | NextAuth in the dashboard only |
| Dashboard to on-call | Direct server-to-server HMAC call; no browser credential |
| Mobile sign-in | Dashboard browser handoff with one-time code |
| Device token | Opaque, hashed, 90 days sliding, one user and workspace and device |
| Device token rotation | Refresh invalidates the previous token |
| Device token revocation | Immediate on device revoke, sign-out, or member removal |

## 2. Open decisions

| Decision | Needed before | Recommendation |
| --- | --- | --- |
| Audit retention | Beta | Short default; plan-specific later |
| Raw payload display | Post-MVP | Add with permissions and redaction |
| Auto-resolve timeout | Beta | No automatic resolve in MVP |
| Escalation delay configurability | Beta | Five-minute default; configurable later |
| Multiple devices per user | Mobile | Allow; page all active devices |
| Mobile capability set | Mobile build | Open; A+ recommended |
| Mobile resolve action | Mobile build | Open |
| Roster placement on mobile | Mobile build | Open |
| Test page targeting | Mobile build | Open |
| Self-removal reason field | Mobile build | Open |
| Hosting target | Deferred | Decide when a deploy is required; persistent process, not serverless |
| Retention posture | Beta | Open; senior sign-off in [`14-retention-and-failures.md`](./14-retention-and-failures.md) |
| Raw payload storage | Ingestion build | Off in the MVP |
| Parse failure body | Ingestion build | None; reason and hash only |
| Degraded threshold | Beta | Open; five failures in ten minutes recommended |
| Disabled source response | Source build | 410 recommended |
| Backup expiry | Beta | Open |
| Legal hold | Public launch | Not in the MVP |
| First named provider adapter | Post-MVP | Choose from partner demand |
| Permanent iOS ceiling | Partner commitment | Accept Time Sensitive if Critical Alerts refused, state clearly |
| Billing gate | Public launch | Not enforced during beta |
| Beta support owner | Before beta | Named person with escalation path |

## 3. Risks

| Risk | Trigger | Response |
| --- | --- | --- |
| Push-only misses page | Partner reports late or missing page | Escalation continues; publish limitation; consider SMS earlier |
| Critical Alerts denied | Apple rejection | Ship Time Sensitive; reapply with evidence |
| Android DND denied | User does not grant access | Show Limited readiness and a warning on shift save |
| Calendar setup too heavy | Partners create shifts manually each week | Add repeating rotation blocks |
| Recurrence edits confusing | Partner changes wrong scope | Require explicit edit scope and preview |
| Generic webhook mapping fails | Real payload has unstable identity | Improve mapping preview; add provider adapter |
| Duplicate pages across sources | Two monitoring tools report same incident | Accept in MVP; document; defer correlation |
| Page storm | Many events at once | Rate limit and coalescing before beta |
| Missed page erodes trust | Any product-caused miss | Treat as incident; pause beta if repeated |
| Responsibility unclear | No support owner during beta | Assign before onboarding |
| Docs drift | Plan and specs disagree | Reconcile before implementation |
| External approval delays | Apple or store review | Start in M0; maintain Time Sensitive fallback |
| Membership-only access | Any member can rotate a source secret | Show secrets once, never return them, audit rotation |
| Unready responder silently staffed | Shift saved with no reachable device | Warn, confirm, show badge, escalate on terminal failure |
| Retention decided ad hoc | Beta nears with no signed posture | Block beta; senior review in `14-retention-and-failures.md` |
| No senior owner named | Open questions 1 to 11 drift | Name the owner before beta planning closes |

## 4. Documentation reconciliation

Before implementation:

- Update PRD scope from five features to include webhook ingestion and shift
  calendar.
- Replace monitor-specific launch gates with source-to-page gates.
- Update page model to be source-neutral.
- Remove monitor attachment from dashboard plan.
- Replace 200-monitor load test with webhook event load.
- Add event-source screens to design.
- Remove multiple-schedule example from MVP design.
- Align index with this plan set.

## 5. Decision process

Every open decision needs:

- Owner.
- Decision date.
- Consequence of delay.
- Product or engineering impact.
- Recorded choice in one source of truth.

## 6. Next planning session

Active-page ownership, readiness, and the identity path are locked. Permissions
and on-call API scopes are deferred. Continue with:

1. Senior review of retention and failure handling.
2. Mobile capability set before the mobile build. Its sub-questions stay open.
3. Hosting target when a deploy is required. Deferred.

No delivery owners and no capacity are assigned. Work is ordered by dependency
and evidence. No dates until ownership exists.

Finish with delivery milestones that have named owners and capacity.
