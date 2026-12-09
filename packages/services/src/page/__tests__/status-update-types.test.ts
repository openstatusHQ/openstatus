import { expect, test } from "vitest";

import { getStatusUpdateTypes } from "../status-update-types";

test("public pages include Email when subscriptions are enabled", () => {
  expect(
    getStatusUpdateTypes({
      accessType: "public",
      emailSubscriptionsEnabled: true,
    }),
  ).toEqual(["email", "slack-feed", "rss", "json"]);
});

test("public pages omit Email when subscriptions are disabled", () => {
  expect(
    getStatusUpdateTypes({
      accessType: "public",
      emailSubscriptionsEnabled: false,
    }),
  ).toEqual(["slack-feed", "rss", "json"]);
});

test("email-domain pages only include Email when subscriptions are enabled", () => {
  expect(
    getStatusUpdateTypes({
      accessType: "email-domain",
      emailSubscriptionsEnabled: true,
    }),
  ).toEqual(["email"]);
});

test("email-domain pages have no subscription options when disabled", () => {
  expect(
    getStatusUpdateTypes({
      accessType: "email-domain",
      emailSubscriptionsEnabled: false,
    }),
  ).toEqual([]);
});
