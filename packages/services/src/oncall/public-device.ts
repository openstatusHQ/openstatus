import type { oncallDevice } from "@openstatus/db/src/schema";
import { readDeviceConfiguration } from "@openstatus/db/src/schema/oncall/validation";

import { type DeviceReadiness, deriveDeviceReadiness } from "./readiness";

export type OncallDeviceRow = typeof oncallDevice.$inferSelect;

/** Mobile-facing device shape. The Expo push token is a credential and is never included. */
export type PublicOnCallDevice = {
  id: string;
  installationId: string;
  configuration: ReturnType<typeof readDeviceConfiguration>;
  readiness: DeviceReadiness;
  createdAt: string;
  updatedAt: string;
  lastReportedAt: string | null;
  lastDeliveredAt: string | null;
  tokenInvalidatedAt: string | null;
  testSentAt: string | null;
  testAckedAt: string | null;
};

function iso(value: Date | null): string | null {
  return value ? value.toISOString() : null;
}

export function toPublicOnCallDevice(row: OncallDeviceRow): PublicOnCallDevice {
  return {
    id: String(row.id),
    installationId: row.installationId,
    configuration: readDeviceConfiguration(row.deviceConfiguration),
    readiness: deriveDeviceReadiness(row),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    lastReportedAt: iso(row.lastReportedAt),
    lastDeliveredAt: iso(row.lastDeliveredAt),
    tokenInvalidatedAt: iso(row.tokenInvalidatedAt),
    testSentAt: iso(row.testSentAt),
    testAckedAt: iso(row.testAckedAt),
  };
}
