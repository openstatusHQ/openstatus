import { describe, expect, test } from "vitest";

import {
  deviceConfigurationSchema,
  readDeviceConfiguration,
} from "./validation";

const shared = {
  deviceName: "Phone",
  appVersion: "1.0.0",
  osVersion: "18.0",
  notificationPermission: "granted",
} as const;

describe("deviceConfigurationSchema", () => {
  test("accepts platform-specific iOS and Android configurations", () => {
    expect(
      deviceConfigurationSchema.safeParse({
        platform: "ios",
        ...shared,
        criticalAlerts: "not_requested",
        timeSensitive: true,
      }).success,
    ).toBe(true);

    expect(
      deviceConfigurationSchema.safeParse({
        platform: "android",
        ...shared,
        dndAccess: false,
        channelBypassDnd: true,
      }).success,
    ).toBe(true);
  });

  test("rejects cross-platform and unknown fields", () => {
    expect(
      deviceConfigurationSchema.safeParse({
        platform: "ios",
        ...shared,
        criticalAlerts: "granted",
        timeSensitive: false,
        dndAccess: true,
      }).success,
    ).toBe(false);
    expect(
      deviceConfigurationSchema.safeParse({
        platform: "android",
        ...shared,
        dndAccess: true,
        channelBypassDnd: false,
        timeSensitive: false,
      }).success,
    ).toBe(false);
    expect(
      deviceConfigurationSchema.safeParse({
        platform: "ios",
        ...shared,
        criticalAlerts: "denied",
        timeSensitive: false,
        model: "unknown-field",
      }).success,
    ).toBe(false);
  });

  test("rejects unknown platform tags", () => {
    expect(
      deviceConfigurationSchema.safeParse({
        platform: "web",
        ...shared,
      }).success,
    ).toBe(false);
  });
});

describe("readDeviceConfiguration", () => {
  test("returns parsed data and maps invalid persisted values to null", () => {
    const ios = {
      platform: "ios",
      ...shared,
      criticalAlerts: "granted",
      timeSensitive: false,
    } as const;

    expect(readDeviceConfiguration(ios)).toEqual(ios);
    expect(
      readDeviceConfiguration({ ...ios, platform: "future-platform" }),
    ).toBe(null);
    expect(readDeviceConfiguration({ staleStoredValue: true })).toBe(null);
    expect(readDeviceConfiguration(null)).toBe(null);
  });
});
