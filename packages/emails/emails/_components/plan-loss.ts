import { formatDay, plural } from "./format";
import type { KeyValueRow } from "./key-value";

/** What the end of a plan costs: part is switched off, the rest deleted later. */
export interface PlanLoss {
  monitorsDeactivated: number;
  pagesDeleted: string[];
  keptPageTitle?: string | null;
  notificationsDeleted: number;
  invitationsDeleted: number;
  membersRemoved: number;
  customDomains: string[];
  sso: boolean;
}

/** The part of the loss that comes with the trim, not with the plan's end. */
export type TrimLoss = Omit<
  PlanLoss,
  "monitorsDeactivated" | "customDomains" | "sso"
>;

/** Switched off the day the plan ends, back on with a new one. Zero rows are dropped. */
export function pausedRows(loss: PlanLoss, past: boolean): KeyValueRow[] {
  const rows: KeyValueRow[] = [];
  if (loss.monitorsDeactivated > 0) {
    rows.push({
      label: past ? "Monitors paused" : "Monitors that get paused",
      value: `${plural(loss.monitorsDeactivated, "monitor")}, oldest stays active`,
    });
  }
  if (loss.customDomains.length > 0) {
    rows.push({
      label: `Custom domain${loss.customDomains.length === 1 ? "" : "s"}${
        past ? " disconnected" : ""
      }`,
      value: loss.customDomains.join(", "),
      mono: true,
    });
  }
  if (loss.sso) {
    rows.push({
      label: "SAML SSO",
      value: past
        ? "Off, IdP configuration kept"
        : "Turns off, IdP configuration kept",
    });
  }
  return rows;
}

/** Whether the end of the grace period takes anything; the kept page is no loss. */
export function hasTrim(loss: TrimLoss): boolean {
  return (
    loss.pagesDeleted.length > 0 ||
    loss.membersRemoved > 0 ||
    loss.invitationsDeleted > 0 ||
    loss.notificationsDeleted > 0
  );
}

/** Deleted for good: at `trimAt`, or already when it is left out. */
export function trimmedRows(loss: TrimLoss, trimAt?: Date): KeyValueRow[] {
  if (!hasTrim(loss)) return [];
  const past = !trimAt;
  const rows: KeyValueRow[] = [];
  if (trimAt) {
    rows.push({
      label: "Gets trimmed on",
      value: formatDay(trimAt),
      bold: true,
    });
  }
  if (loss.pagesDeleted.length > 0) {
    rows.push({
      label: past ? "Status pages deleted" : "Status pages that get deleted",
      value: loss.pagesDeleted.join(", "),
      tone: "danger",
    });
  }
  if (loss.keptPageTitle) {
    rows.push({ label: "Status page kept", value: loss.keptPageTitle });
  }
  if (loss.membersRemoved > 0) {
    rows.push({
      label: past ? "Members removed" : "Members that lose access",
      value: plural(loss.membersRemoved, "member"),
    });
  }
  if (loss.invitationsDeleted > 0) {
    rows.push({
      label: "Pending invitations",
      value: `${loss.invitationsDeleted} ${past ? "deleted" : "get deleted"}`,
    });
  }
  if (loss.notificationsDeleted > 0) {
    rows.push({
      label: "Notification channels",
      value: `${loss.notificationsDeleted} ${past ? "removed" : "get removed"}, one stays`,
    });
  }
  return rows;
}
