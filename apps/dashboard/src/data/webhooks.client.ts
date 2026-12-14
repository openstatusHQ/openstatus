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

const resourceLabels: Record<string, string> = {
  status_report: "Status reports",
  maintenance: "Maintenances",
  incident: "Incidents",
  monitor: "Monitors",
  status_page: "Status pages",
  page_component: "Page components",
  notification: "Notification channels",
  private_location: "Private locations",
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
