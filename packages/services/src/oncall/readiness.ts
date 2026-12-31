import {
  type DeviceConfiguration,
  readDeviceConfiguration,
} from "@openstatus/db/src/schema/oncall/validation";

export type DeviceReadiness =
  | "ready"
  | "limited"
  | "setup_incomplete"
  | "unreachable"
  | "unknown";

type ReadinessInputs = {
  expoPushToken: string | null;
  tokenInvalidatedAt: Date | null;
  deviceConfiguration: unknown;
};

/**
 * Derive how reachable a registered device is from its last reported
 * configuration. Pure — also used to shape the public device output.
 */
export function deriveDeviceReadiness(
  device: ReadinessInputs,
): DeviceReadiness {
  if (device.tokenInvalidatedAt) return "unreachable";
  if (!device.expoPushToken) return "setup_incomplete";

  const configuration = readDeviceConfiguration(device.deviceConfiguration);
  if (!configuration) return "unknown";
  if (
    configuration.notificationPermission === "denied" ||
    configuration.notificationPermission === "undetermined"
  ) {
    return "setup_incomplete";
  }
  if (configuration.notificationPermission === "provisional") {
    return "limited";
  }
  if (
    configuration.platform === "ios" &&
    configuration.criticalAlerts !== "granted"
  ) {
    return "limited";
  }
  if (
    configuration.platform === "android" &&
    !(configuration.dndAccess && configuration.channelBypassDnd)
  ) {
    return "limited";
  }
  return "ready";
}

export type { DeviceConfiguration };
