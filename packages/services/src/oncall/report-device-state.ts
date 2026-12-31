import { eq } from "@openstatus/db";
import { oncallDevice } from "@openstatus/db/src/schema";

import { requireScope } from "../auth";
import { type ServiceContext, withTransaction } from "../context";
import { requireFeature } from "../features";
import {
  assertActorInWorkspace,
  getOwnDevice,
  requireGrantId,
} from "./internal";
import { type PublicOnCallDevice, toPublicOnCallDevice } from "./public-device";
import {
  type ReportDeviceStateInput,
  reportDeviceStateInputSchema,
} from "./schemas";

// oxlint-disable-next-line openstatus/services-mutation-guards -- on-call device state reports are telemetry, not member actions (docs/AUDIT_LOGS.md)
export async function reportDeviceState(args: {
  ctx: ServiceContext;
  input: ReportDeviceStateInput;
}): Promise<PublicOnCallDevice> {
  const { ctx } = args;
  requireScope(ctx, "incidents:write");
  requireFeature(ctx, "alerts");
  requireGrantId(ctx);

  const parsed = reportDeviceStateInputSchema.parse(args.input);
  const now = new Date();

  return withTransaction(ctx, async (tx) => {
    await assertActorInWorkspace(tx, ctx);
    const existing = await getOwnDevice(tx, ctx, parsed.installationId);

    const updated = await tx
      .update(oncallDevice)
      .set({
        deviceConfiguration: parsed.configuration,
        lastReportedAt: now,
        updatedAt: now,
      })
      .where(eq(oncallDevice.id, existing.id))
      .returning()
      .get();
    if (!updated) throw new Error("Failed to update oncall device");

    return toPublicOnCallDevice(updated);
  });
}
