import { MAX_DELIVERY_UPDATE_IDS as SERVICE_MAX_DELIVERY_UPDATE_IDS } from "@openstatus/services/page-update/delivery-status";
import { describe, expect, it } from "vitest";

import {
  MAX_DELIVERY_UPDATE_IDS,
  type PageUpdateDelivery,
  deliveryPollInterval,
  deliveryUpdateIds,
  noRecipientLabel,
} from "./page-update-delivery";

const done = (
  counts: Partial<PageUpdateDelivery> = {},
): PageUpdateDelivery => ({
  state: "done",
  delivered: 0,
  pending: 0,
  failed: 0,
  skipped: 0,
  canceled: 0,
  partial: false,
  ...counts,
});

describe("deliveryUpdateIds", () => {
  it("keeps as many ids as the service accepts", () => {
    expect(MAX_DELIVERY_UPDATE_IDS).toBe(SERVICE_MAX_DELIVERY_UPDATE_IDS);
  });

  it("is one order whatever the timeline's", () => {
    expect(deliveryUpdateIds([{ id: 3 }, { id: 1 }, { id: 3 }])).toEqual([
      1, 3,
    ]);
  });

  it("keeps the newest ids of a timeline longer than the list takes", () => {
    const updates = Array.from({ length: 2_500 }, (_, i) => ({
      id: 2_500 - i,
    }));
    const ids = deliveryUpdateIds(updates);
    expect(ids).toHaveLength(MAX_DELIVERY_UPDATE_IDS);
    expect(ids[0]).toBe(501);
    expect(ids.at(-1)).toBe(2_500);
  });
});

describe("deliveryPollInterval", () => {
  it("polls every 3 s for the first minute, then every 15 s", () => {
    expect(deliveryPollInterval(0)).toBe(3_000);
    expect(deliveryPollInterval(59_999)).toBe(3_000);
    expect(deliveryPollInterval(60_000)).toBe(15_000);
    expect(deliveryPollInterval(6 * 60 * 60 * 1000)).toBe(15_000);
  });
});

describe("noRecipientLabel", () => {
  it("names a fan-out that matched nobody", () => {
    expect(noRecipientLabel(done())).toBe("No subscribers");
  });

  it("says when everyone matched was skipped or canceled", () => {
    expect(noRecipientLabel(done({ skipped: 1 }))).toBe("1 subscriber skipped");
    expect(noRecipientLabel(done({ skipped: 4 }))).toBe(
      "4 subscribers skipped",
    );
    expect(noRecipientLabel(done({ canceled: 2 }))).toBe(
      "Canceled before sending",
    );
    expect(noRecipientLabel(done({ skipped: 1, canceled: 2 }))).toBe(
      "1 skipped · 2 canceled",
    );
  });

  it("counts as usual once anyone was sent to, or while sending", () => {
    expect(noRecipientLabel(done({ delivered: 1 }))).toBeNull();
    expect(noRecipientLabel(done({ failed: 1, skipped: 1 }))).toBeNull();
    expect(noRecipientLabel({ ...done(), state: "sending" })).toBeNull();
  });
});
