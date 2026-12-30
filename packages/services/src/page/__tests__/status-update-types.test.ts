import { subscriptionChannels } from "@openstatus/db/src/schema/pages/constants";
import { expect, test } from "vitest";

import { getStatusUpdateTypes } from "../status-update-types";

const ALL = [...subscriptionChannels];

test("public pages include Email when subscriptions are enabled", () => {
  expect(
    getStatusUpdateTypes({
      accessType: "public",
      emailSubscriptionsEnabled: true,
      subscriptionChannels: ALL,
    }),
  ).toEqual(["email", "slack-feed", "rss", "json"]);
});

test("public pages omit Email when subscriptions are disabled", () => {
  expect(
    getStatusUpdateTypes({
      accessType: "public",
      emailSubscriptionsEnabled: false,
      subscriptionChannels: ALL,
    }),
  ).toEqual(["slack-feed", "rss", "json"]);
});

test("email-domain pages only include Email when subscriptions are enabled", () => {
  expect(
    getStatusUpdateTypes({
      accessType: "email-domain",
      emailSubscriptionsEnabled: true,
      subscriptionChannels: ALL,
    }),
  ).toEqual(["email"]);
});

test("email-domain pages have no subscription options when disabled", () => {
  expect(
    getStatusUpdateTypes({
      accessType: "email-domain",
      emailSubscriptionsEnabled: false,
      subscriptionChannels: ALL,
    }),
  ).toEqual([]);
});

test("public pages omit the channels the page turns off", () => {
  expect(
    getStatusUpdateTypes({
      accessType: "public",
      emailSubscriptionsEnabled: true,
      subscriptionChannels: ["slack-feed", "json"],
    }),
  ).toEqual(["slack-feed", "json"]);
});

test("email-domain pages have no subscription options when the page turns off Email", () => {
  expect(
    getStatusUpdateTypes({
      accessType: "email-domain",
      emailSubscriptionsEnabled: true,
      subscriptionChannels: ["slack-feed", "rss", "json"],
    }),
  ).toEqual([]);
});

test("password pages keep every channel", () => {
  expect(
    getStatusUpdateTypes({
      accessType: "password",
      emailSubscriptionsEnabled: true,
      subscriptionChannels: ALL,
    }),
  ).toEqual(["email", "slack-feed", "rss", "json"]);
});

test("ip-restriction pages omit the Slack feed", () => {
  expect(
    getStatusUpdateTypes({
      accessType: "ip-restriction",
      emailSubscriptionsEnabled: true,
      subscriptionChannels: ALL,
    }),
  ).toEqual(["email", "rss", "json"]);
});
