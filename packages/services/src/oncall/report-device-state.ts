import { eq } from "@openstatus/db";
import { oncallDevice } from "@openstatus/db/src/schema";

import { emitAudit } from "../audit";
import { requireScope } from "../auth";
import { type ServiceContext, withTransaction } from "../context";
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

export async function reportDeviceState(args: {
  ctx: ServiceContext;
  input: ReportDeviceStateInput;
}): Promise<PublicOnCallDevice> {
  const { ctx } = args;
  requireScope(ctx, "incidents:write");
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

    await emitAudit(tx, ctx, {
      action: "oncall_device.update",
      entityType: "oncall_device",
      entityId: updated.id,
      before: existing,
      after: updated,
    });
    return toPublicOnCallDevice(updated);
  });
}
