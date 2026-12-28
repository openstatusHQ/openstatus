import { describe, expect, test } from "vitest";

import {
  pageOrderingKey,
  pageUpdateEmail,
  pageUpdateFanout,
  pageUpdateSlack,
  pageUpdateSubjectKey,
  pageUpdateWebhook,
  subscriberDedupKey,
  subscriberOrderingKey,
} from "../kinds";

describe("page update kinds", () => {
  test("lanes, deadlines and retention", () => {
    expect(
      [
        pageUpdateFanout,
        pageUpdateEmail,
        pageUpdateWebhook,
        pageUpdateSlack,
      ].map((k) => [k.kind, k.lane, k.deadlineSeconds, k.retentionDays]),
    ).toEqual([
      ["page_update.fanout", "fanout", 21_600, 45],
      ["page_update.email", "subscribers", 21_600, 7],
      ["page_update.webhook", "hooks", 21_600, 7],
      ["page_update.slack", "hooks", 21_600, 7],
    ]);
  });

  test("delivery payloads carry the subscriber", () => {
    const payload = { type: "maintenance_update", updateId: 1 } as const;
    expect(pageUpdateFanout.payload.safeParse(payload).success).toBe(true);
    expect(pageUpdateEmail.payload.safeParse(payload).success).toBe(false);
    expect(
      pageUpdateEmail.payload.safeParse({ ...payload, subscriberId: 2 })
        .success,
    ).toBe(true);
  });

  test("keys", () => {
    const createdAt = new Date("2026-01-01T10:00:00.900Z");
    const subject = pageUpdateSubjectKey("status_report_update", 12, createdAt);
    expect(subject).toBe("status_report_update:12:1767261600");
    expect(pageOrderingKey(3)).toBe("page:3");
    expect(subscriberDedupKey(subject, 7)).toBe(
      "status_report_update:12:1767261600:sub:7",
    );
    expect(subscriberOrderingKey(7)).toBe("sub:7");
  });

  test("two updates that share an id but not a creation second differ", () => {
    const at = (iso: string) =>
      pageUpdateSubjectKey("maintenance_update", 5, new Date(iso));
    expect(at("2026-01-01T10:00:00Z")).not.toBe(at("2026-01-01T10:00:01Z"));
    expect(pageUpdateSubjectKey("maintenance_update", 5, null)).toBe(
      "maintenance_update:5:0",
    );
  });
});
