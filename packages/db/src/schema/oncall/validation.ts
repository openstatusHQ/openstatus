import { z } from "zod";

const baseDeviceConfiguration = {
  deviceName: z.string().max(100),
  appVersion: z.string().max(32),
  osVersion: z.string().max(32),
  notificationPermission: z.enum([
    "granted",
    "provisional",
    "denied",
    "undetermined",
  ]),
};

export const deviceConfigurationSchema = z.discriminatedUnion("platform", [
  z
    .object({
      platform: z.literal("ios"),
      ...baseDeviceConfiguration,
      criticalAlerts: z.enum(["granted", "denied", "not_requested"]),
      timeSensitive: z.boolean(),
    })
    .strict(),
  z
    .object({
      platform: z.literal("android"),
      ...baseDeviceConfiguration,
      dndAccess: z.boolean(),
      channelBypassDnd: z.boolean(),
    })
    .strict(),
]);

export type DeviceConfiguration = z.infer<typeof deviceConfigurationSchema>;

/** Returns null for stale or otherwise invalid persisted configuration data. */
export function readDeviceConfiguration(
  value: unknown,
): DeviceConfiguration | null {
  const parsed = deviceConfigurationSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}
