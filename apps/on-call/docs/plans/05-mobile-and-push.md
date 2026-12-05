> Consolidated into [ON-CALL-MVP-PLAN.md](./ON-CALL-MVP-PLAN.md). This file is kept for history.

# 05 — Mobile and push

**Status:** Draft
**Depends on:** [`04-escalation-pages.md`](./04-escalation-pages.md)
**Next:** [`06-dashboard.md`](./06-dashboard.md)

## 1. Purpose

The mobile app exists to wake a responder and let them acknowledge without
opening the app.

Push is the only paging channel in the MVP. There is no email, Slack, SMS, or
voice fallback.

## 2. Required capabilities

- Sign in through the dashboard browser handoff.
- Store the device token in SecureStore.
- Register device.
- Refresh or revoke device registration.
- Request notification permission.
- Request Android Do Not Disturb access.
- Report permission and DND state.
- Receive test page.
- Receive real page.
- Show source, severity, title, summary, and escalation state.
- Acknowledge from notification.
- Acknowledge inside app.
- Open page detail from notification.
- Show current device readiness.

## 3. Onboarding

1. Sign in with workspace account.
2. Explain that this device will receive pages.
3. Request notification permission.
4. Request Android DND access when applicable.
5. Show granted or denied state in words.
6. Send test page.
7. Require acknowledgement of test page.
8. Complete setup only after successful test.

Denied permission must be visible. It must never be reported as ready.

## 4. Do Not Disturb

### iOS

- Apply for Critical Alerts entitlement immediately.
- Use Time Sensitive notifications while approval is pending.
- Show the current ceiling honestly.

### Android

- Use a dedicated high-importance notification channel.
- Request Do Not Disturb access explicitly.
- Detect granted state.
- Show missing access on device and responder views.

No promise the platform cannot keep.

## 5. Acknowledgement

Notification action must:

- Identify page and device.
- Authenticate.
- Be idempotent.
- Record actor and surface.
- Stop escalation.
- Show success or failure clearly.

Edge cases:

- Session expired.
- Device token revoked.
- Page already acknowledged.
- Page already resolved.
- Network unavailable.
- Notification opened after resolution.

Acknowledgement must not appear successful until server confirms it, unless an
explicit queued state is shown.

## 6. Device state

Each device reports:

- User.
- Platform.
- Push token.
- Notification permission.
- DND access.
- Last seen.
- Revoked state.
- Derived readiness level.
- Last successful delivery.

Readiness levels and their thresholds are defined in
[`12-device-readiness.md`](./12-device-readiness.md). Registration alone is never
Ready.

## 7. Delivery visibility

- Delivery attempt and status must be recorded.
- Failed delivery must be visible in page history.
- Unreachable responder must be visible before an incident when possible.
- Transient push errors retry three times within 30 seconds.
- A terminal failure for every device of a step escalates immediately.
- Accepted delivery without acknowledgement keeps the normal delay.
- Push receipt failure triggers escalation, not silent retry forever.

## 8. External dependencies

- Apple Developer team.
- Bundle identifier.
- Critical Alerts entitlement request.
- APNs key.
- Firebase project and FCM service account.
- Expo/EAS project.
- Expo access token.
- TestFlight and Play internal testing accounts.
- At least one physical Android and one physical iPhone.

Start external work before server implementation.

## 9. Open decisions

- One or many active devices per user.
- Mobile capability set. See
  [`13-identity-and-access.md`](./13-identity-and-access.md) section 9.
- Critical Alerts fallback as permanent iOS ceiling.
- Android full-screen intent requirement.
- Offline acknowledgement queue behaviour.

## 10. Acceptance scenarios

1. New user signs in through the dashboard handoff and registers device.
2. Missing notification permission is visible.
3. Missing Android DND access is visible.
4. Test page reaches device.
5. Test page can be acknowledged from notification.
6. Real page opens page detail on tap.
7. Acknowledgement from notification stops escalation.
8. Duplicate taps record one actor.
9. Revoked device cannot receive or acknowledge.
10. Page wakes iPhone with Focus or DND enabled using approved level.
11. Page wakes Android with DND enabled after granted access.
12. Delivery failure appears in page history.
