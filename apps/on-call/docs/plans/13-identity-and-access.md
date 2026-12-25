> Consolidated into [ON-CALL-MVP-PLAN.md](./ON-CALL-MVP-PLAN.md). This file is kept for history.

# 13 — Identity and access path

**Status:** Draft
**Depends on:** [`05-mobile-and-push.md`](./05-mobile-and-push.md), [`12-device-readiness.md`](./12-device-readiness.md)
**Next:** Mobile capability set, then hosting target

## 1. Decision summary

- NextAuth in the dashboard stays the only identity source.
- Dashboard keeps its session cookie. The browser never receives an on-call
  token.
- Dashboard calls on-call directly, server to server, with an HMAC-signed
  request.
- Mobile signs in through a dashboard browser handoff and receives an opaque
  device token.
- Device token lifetime is 90 days, sliding on use.
- One device token is bound to one user, one workspace, and one device.
- Mobile capability set remains open. Configuration stays on the dashboard
  unless the open decision says otherwise.

## 2. Identity source

- Users, accounts, and workspace membership stay in the current tables.
- Dashboard providers stay unchanged: GitHub, Google, SSO, and Resend magic
  link.
- No second user store.
- No password login.
- On-call checks membership against the shared database through the shared auth
  package.
- On-call never sees the NextAuth cookie.

## 3. Dashboard access

- Dashboard pages and tRPC keep using the NextAuth session.
- Dashboard server resolves the session, then calls on-call directly.
- The call is server to server with an HMAC signature, timestamp, workspace id,
  and user id.
- On-call rejects a stale timestamp.
- On-call derives workspace from the signed claim, never from the request body.
- Browser holds no on-call credential.
- Dashboard session lifetime stays at the NextAuth default.
- `apps/server` is not in the path. This closes the open question in
  `apps/on-call/docs/TECH.md`.

## 4. Mobile sign-in handoff

1. App opens the system browser to the dashboard sign-in page with a native
   redirect.
2. User signs in with an existing provider.
3. Dashboard mints a one-time code bound to user, workspace, and redirect.
4. Dashboard redirects to `openstatus-oncall://auth?code=...`.
5. App sends the code and device metadata to on-call.
6. On-call validates the code, issues a device token, and stores only its hash.
7. App stores the token in SecureStore.

Code rules:

- Single use.
- 60-second lifetime.
- Hashed at rest.
- Bound to the redirect scheme.
- Bound to the user and workspace at issue time.
- Rejected if already used or expired.

This reuses every existing identity provider, including SSO. No new OAuth client
and no API-key scope.

## 5. Device token

| Property | Rule |
| --- | --- |
| Format | Opaque random string, not a JWT |
| Storage | Hashed in database, plaintext only on device |
| Lifetime | 90 days, sliding on use |
| Scope | On-call `/v1/*` for one user, one workspace, one device |
| Transport | `Authorization: Bearer` |
| Revocation | Immediate on device revoke or sign-out |
| Rotation | New token on refresh, old token invalidated |
| Logging | Never logged, never placed in a push payload |

## 6. Notification acknowledgement

- Notification action uses the stored device token.
- Server confirms before the app shows success.
- Expired or revoked token opens the app at sign-in with the page id preserved.
- No optimistic success and no offline queue in MVP.
- Duplicate taps stay idempotent.

## 7. Workspace binding

- Device token is bound to one workspace at issue time.
- App shows the workspace name on the device screen.
- Switching workspaces in MVP means signing in again.
- Multi-workspace selection is deferred.

## 8. Revocation and failure

| Case | Behaviour |
| --- | --- |
| User signs out | Token revoked server-side and removed from SecureStore |
| Device revoked from dashboard | Next request returns 401; app clears session |
| Token expired | App starts sign-in handoff; page action resumes after |
| Code reused or expired | Sign-in fails with a clear message |
| Code for another redirect | Rejected |
| User removed from workspace | Token invalid on next request |
| Token leaked | Revocation is immediate; plaintext is not recoverable from storage |

## 9. Open decision: mobile capability set

The device token proves a person. It does not decide which product actions the
phone may perform.

| Option | Includes | Tradeoff |
| --- | --- | --- |
| A | Page list and detail, acknowledge, resolve, device registration, test page, read-only current roster | Small surface. Configuration stays on the dashboard |
| B | A plus self-removal with cover check, and override request for self | Useful when a responder must step away. Adds schedule logic and cover validation to mobile |
| C | B plus shift and source configuration | Duplicates the dashboard. High-risk on a small screen and a lost phone |

Recommendation: A+ for the MVP. Self-removal is already promised, and the
responder holds the phone. Configuration stays on the dashboard.

The option and all four sub-questions stay open until the mobile build starts.
No mobile screen is blocked before then except sign-in and device registration.

1. Is manual resolve a mobile action, or dashboard only?
2. Does the read-only roster belong on the home screen or behind a tab?
3. Can a device token request a test page for another responder?
4. Should self-removal be option B in the MVP?

## 10. Acceptance scenarios

1. Dashboard sign-in works unchanged.
2. Browser never receives an on-call token.
3. Dashboard loads the current roster through a direct signed call.
4. Mobile handoff completes and stores a device token.
5. One-time code cannot be reused.
6. Expired code is rejected.
7. Device token reads pages and acknowledges.
8. Device token cannot create a shift or source under option A.
9. Revoked device gets 401 and returns to sign-in.
10. Removed member loses access on next request.
11. Acknowledgement from notification records actor and surface.
12. Token refresh invalidates the previous token.
13. Stale signed dashboard request is rejected.

## 11. Deferred

- Multi-workspace selection on one device.
- Refresh tokens separate from the device token.
- Passkeys or biometric re-authentication.
- Shared devices.
- On-call API keys.
- Mobile configuration surfaces.
