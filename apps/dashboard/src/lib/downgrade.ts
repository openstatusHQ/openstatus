import type { DowngradeGrace } from "@openstatus/services/workspace";

function count(n: number, word: string) {
  return `${n} ${word}${n === 1 ? "" : "s"}`;
}

/** What went off with the plan and comes back with a new one. */
export function describeSwitchedOff({
  monitors,
  customDomains,
  sso,
}: DowngradeGrace["switchedOff"]): string {
  return [
    ...(monitors > 0 ? [count(monitors, "monitor")] : []),
    ...customDomains,
    ...(sso ? ["SAML SSO"] : []),
  ].join(", ");
}

/** What is gone for good once the grace period ends. */
export function describeDeletedLater({
  pages,
  members,
  invitations,
  notifications,
}: DowngradeGrace["deletedLater"]): string {
  return [
    ...(pages.length > 0
      ? [`${count(pages.length, "status page")} (${pages.join(", ")})`]
      : []),
    ...(members > 0 ? [count(members, "member")] : []),
    ...(invitations > 0 ? [count(invitations, "pending invitation")] : []),
    ...(notifications > 0
      ? [count(notifications, "notification channel")]
      : []),
  ].join(", ");
}
