import type { RouterOutputs } from "@openstatus/api";

import type { StatusVariant } from "@/components/common/status/dot";
import { formatDateTimeWithYear, formatDurationShort } from "@/lib/formatter";

export type DraftItem = RouterOutputs["draft"]["list"]["items"][number];

/** What a draft does when it is published, by its stored verb. */
export const draftVerbLabels: Record<string, string> = {
  "statusReport.create": "New status report",
  "statusReport.addUpdate": "Status report update",
  "statusReport.resolve": "Resolve status report",
  "statusReport.update": "Edit status report",
  "maintenance.create": "New maintenance",
  "maintenance.addUpdate": "Maintenance update",
  "maintenance.update": "Edit maintenance",
};

export function draftVerbLabel(verb: string): string {
  return draftVerbLabels[verb] ?? verb;
}

export type DraftState = "pending" | "expired" | "published" | "discarded";

export function draftState(draft: {
  status: DraftItem["status"];
  expired: boolean;
}): DraftState {
  return draft.expired ? "expired" : draft.status;
}

export const draftStateConfig: Record<
  DraftState,
  { label: string; variant: StatusVariant }
> = {
  pending: { label: "Draft", variant: "warning" },
  expired: { label: "Expired", variant: "default" },
  published: { label: "Published", variant: "success" },
  discarded: { label: "Discarded", variant: "default" },
};

/** `expires in 3h`, `expired`, or nothing once the draft is settled. */
export function draftExpiry(
  draft: { status: DraftItem["status"]; expired: boolean; expiresAt: Date },
  now: Date,
): string | null {
  if (draft.status !== "pending") return null;
  if (draft.expired || draft.expiresAt.getTime() <= now.getTime()) {
    return "expired";
  }
  return `expires in ${formatDurationShort(draft.expiresAt.getTime() - now.getTime())}`;
}

/** Who wrote it: the member, or the agent that acted for them or on a key. */
export function draftAuthorLabel(draft: {
  draftedBy: DraftItem["draftedBy"];
  createdByUser: DraftItem["createdByUser"];
}): string {
  const name = draft.createdByUser?.name;
  if (draft.draftedBy === "agent") return name ? `Agent, for ${name}` : "Agent";
  return name ?? "Unknown";
}

const NOTIFY_VERBS = new Set([
  "statusReport.create",
  "statusReport.addUpdate",
  "statusReport.resolve",
  "maintenance.create",
  "maintenance.addUpdate",
]);

/** Whether publishing this draft can notify subscribers. */
export function draftCanNotify(verb: string): boolean {
  return NOTIFY_VERBS.has(verb);
}

// Input fields the review screen edits or names elsewhere; the rest are listed.
const HANDLED_FIELDS = new Set([
  "title",
  "message",
  "notify",
  "id",
  "statusReportId",
  "maintenanceId",
]);

const FIELD_LABELS: Record<string, string> = {
  status: "Status",
  date: "Date",
  from: "From",
  to: "To",
  pageId: "Status page",
  pageComponentIds: "Components",
  componentImpacts: "Impacts",
  incidentId: "Incident",
};

/** The stored input's other fields, as label and text, for a read-only list. */
export function draftFields(
  input: Record<string, unknown>,
): { name: string; label: string; value: string }[] {
  return Object.entries(input)
    .filter(([name, value]) => !HANDLED_FIELDS.has(name) && value != null)
    .map(([name, value]) => ({
      name,
      label: FIELD_LABELS[name] ?? name,
      value: fieldText(value),
    }));
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;

function fieldText(value: unknown): string {
  if (typeof value === "string") {
    return ISO_DATE.test(value)
      ? formatDateTimeWithYear(new Date(value))
      : value.replaceAll("_", " ");
  }
  if (Array.isArray(value)) {
    if (value.length === 0) return "None";
    return value
      .map((item) =>
        item && typeof item === "object"
          ? Object.values(item).map(fieldText).join(": ")
          : fieldText(item),
      )
      .join(", ");
  }
  return String(value);
}
