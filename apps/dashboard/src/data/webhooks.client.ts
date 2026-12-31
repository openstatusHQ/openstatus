import type { RouterOutputs } from "@openstatus/api";
import {
  type SubscribableEventType,
  subscribableEventTypes,
  webhookEvents,
} from "@openstatus/webhook";

import type { StatusVariant } from "@/components/common/status/dot";
import type { OptionListItem } from "@/components/content/form/option-list";

type Endpoint = RouterOutputs["webhookEndpoint"]["list"][number];
type Delivery =
  RouterOutputs["webhookEndpoint"]["listDeliveries"]["data"][number];

export const DELIVERIES_PAGE_SIZE = 25;

/**
 * The offset of the next page of deliveries: the rows loaded so far, until
 * they reach the total. `offset` is the last page's param, unset on the first.
 */
export function nextDeliveriesOffset(
  page: { data: unknown[]; totalSize: number } | undefined,
  _pages: unknown,
  offset: number | null | undefined,
): number | undefined {
  if (!page || page.data.length === 0) return undefined;
  const next = (offset ?? 0) + page.data.length;
  return next < page.totalSize ? next : undefined;
}

const resourceLabels: Record<string, string> = {
  status_report: "Status reports",
  status_report_update: "Status report updates",
  maintenance: "Maintenances",
  maintenance_update: "Maintenance updates",
  incident: "Incidents",
  monitor: "Monitors",
  status_page: "Status pages",
  page_component: "Page components",
  notification: "Notification channels",
  private_location: "Private locations",
  draft: "Drafts",
};

function resourceOf(type: string) {
  return type.split(".")[0] ?? type;
}

function resourceLabel(resource: string) {
  return resourceLabels[resource] ?? resource.replaceAll("_", " ");
}

/** The catalog's subscribable types, one group per resource, in catalog order. */
export const eventTypeOptions: OptionListItem<string>[] = (() => {
  const groups = new Map<string, SubscribableEventType[]>();
  for (const type of subscribableEventTypes) {
    const resource = resourceOf(type);
    groups.set(resource, [...(groups.get(resource) ?? []), type]);
  }
  return [...groups].map(([resource, types]) => ({
    id: resource,
    label: resourceLabel(resource),
    children: types.map((type) => ({
      id: type,
      label: type,
      description: webhookEvents[type].description,
    })),
  }));
})();

export type EventTypeSummary = {
  /** `status_report.*` for a whole resource, the type itself otherwise. */
  label: string;
  /** The types the label stands for. */
  types: string[];
};

/**
 * An endpoint's event types, shortest honest form: "All events" when it has
 * the whole catalog, `resource.*` for a resource it has every type of, and
 * the remaining types one by one. Catalog order; unknown types come last.
 */
export function summarizeEventTypes(
  types: readonly string[],
): EventTypeSummary[] {
  const selected = new Set(types);
  const summary: EventTypeSummary[] = [];
  for (const group of eventTypeOptions) {
    const all = (group.children ?? []).map((child) => child.id);
    const own = all.filter((type) => selected.has(type));
    for (const type of own) selected.delete(type);
    if (own.length > 1 && own.length === all.length) {
      summary.push({ label: `${group.id}.*`, types: own });
    } else {
      summary.push(...own.map((type) => ({ label: type, types: [type] })));
    }
  }
  if (
    selected.size === 0 &&
    types.length > 0 &&
    summary.length === eventTypeOptions.length &&
    summary.every((item) => item.label.endsWith(".*"))
  ) {
    return [{ label: "All events", types: [...types] }];
  }
  return [
    ...summary,
    ...[...selected].map((type) => ({ label: type, types: [type] })),
  ];
}

export function isSubscribableEventType(
  value: string,
): value is SubscribableEventType {
  return (subscribableEventTypes as readonly string[]).includes(value);
}

/** The endpoint's host, short enough to type when confirming a delete. */
export function endpointHost(url: string) {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

export function endpointStatus(
  endpoint: Pick<Endpoint, "status" | "disabledReason">,
): { label: string; variant: StatusVariant; hint?: string } {
  if (endpoint.status === "active") {
    return { label: "Active", variant: "success" };
  }
  switch (endpoint.disabledReason) {
    case "failing":
      return {
        label: "Disabled: failing",
        variant: "destructive",
        hint: "Deliveries kept failing for 24 hours. Fix the receiver, then enable it.",
      };
    case "gone":
      return {
        label: "Disabled: gone",
        variant: "destructive",
        hint: "The endpoint answered 410 Gone. Enable it once it accepts events again.",
      };
    default:
      return { label: "Disabled", variant: "default" };
  }
}

export const deliveryStatusVariant: Record<Delivery["status"], StatusVariant> =
  {
    pending: "default",
    success: "success",
    failed: "destructive",
  };

/** 2xx reads as success, anything else as a failure, no response as muted. */
export function httpStatusVariant(
  status: number | null,
): "muted" | "success" | "destructive" {
  if (status === null) return "muted";
  return status >= 200 && status < 300 ? "success" : "destructive";
}

type DeliveryState = Pick<Delivery, "status" | "attempts">;

/**
 * The later of two reads of one delivery. A delivery only moves forward
 * (attempts grow, `pending` settles once), so whichever cache was filled
 * last does not matter.
 */
export function latestDelivery<
  A extends DeliveryState,
  B extends DeliveryState,
>(a: A, b: B | undefined): A | B {
  if (!b) return a;
  if (b.attempts !== a.attempts) return b.attempts > a.attempts ? b : a;
  return a.status === "pending" && b.status !== "pending" ? b : a;
}

export const deliveryTriggerLabel: Record<Delivery["trigger"], string> = {
  event: "Event",
  replay: "Replay",
  test: "Test",
};

/** When the previous secret stops signing, while it still does. */
export function previousSecretExpiry(
  endpoint: Pick<Endpoint, "previousSecretExpiresAt">,
  now = new Date(),
): Date | null {
  const expiresAt = endpoint.previousSecretExpiresAt;
  return expiresAt && expiresAt > now ? expiresAt : null;
}

/** The payload as sent, indented; a body that does not parse is shown as is. */
export function formatPayload(payload: string) {
  try {
    return JSON.stringify(JSON.parse(payload), null, 2);
  } catch {
    return payload;
  }
}
