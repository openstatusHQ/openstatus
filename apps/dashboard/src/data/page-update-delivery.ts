import type { RouterOutputs } from "@openstatus/api";

export type PageUpdateDeliveries = NonNullable<
  RouterOutputs["pageUpdateDelivery"]["list"]
>;
export type PageUpdateDelivery =
  PageUpdateDeliveries extends Map<number, infer D> ? D : never;

/**
 * The most ids the list takes (`MAX_DELIVERY_UPDATE_IDS` in services, which a
 * client module cannot import).
 */
export const MAX_DELIVERY_UPDATE_IDS = 2_000;

/** One order, so the page's prefetch and the client's query share a key. */
export function deliveryUpdateIds(updates: { id: number }[]): number[] {
  return [...new Set(updates.map((u) => u.id))]
    .sort((a, b) => a - b)
    .slice(-MAX_DELIVERY_UPDATE_IDS);
}

const FAST_POLL_MS = 3_000;
const SLOW_POLL_MS = 15_000;
const FAST_POLL_FOR_MS = 60_000;

/** Slow after a minute, so an outage that keeps rows pending is not polled every few seconds. */
export function deliveryPollInterval(activeForMs: number): number {
  return activeForMs < FAST_POLL_FOR_MS ? FAST_POLL_MS : SLOW_POLL_MS;
}

export function isDeliveryActive(delivery: PageUpdateDelivery): boolean {
  return delivery.state === "queued" || delivery.state === "sending";
}

/** A done fan-out reached nobody when nobody matched or all were skipped or canceled. */
export function noRecipientLabel(delivery: PageUpdateDelivery): string | null {
  if (delivery.state !== "done") return null;
  if (delivery.delivered + delivery.pending + delivery.failed > 0) return null;
  const { skipped, canceled } = delivery;
  if (skipped === 0 && canceled === 0) return "No subscribers";
  if (skipped === 0) return "Canceled before sending";
  if (canceled === 0) {
    return skipped === 1
      ? "1 subscriber skipped"
      : `${skipped} subscribers skipped`;
  }
  return `${skipped} skipped · ${canceled} canceled`;
}
