import { eq } from "@openstatus/db";
import { oncallDevice } from "@openstatus/db/src/schema";

import { emitAudit } from "../audit";
import { requireScope } from "../auth";
import { type ServiceContext, withTransaction } from "../context";
import {
  assertActorInWorkspace,
  requireActorUserId,
  requireGrantId,
} from "./internal";
import { type PublicOnCallDevice, toPublicOnCallDevice } from "./public-device";
import { type RegisterDeviceInput, registerDeviceInputSchema } from "./schemas";

/**
 * Registers (or rebinds) an app installation to the caller's grant.
 * Re-login with a fresh grant rebinds the same installation row instead
 * of colliding with the unique index.
 */
export async function registerDevice(args: {
  ctx: ServiceContext;
  input: RegisterDeviceInput;
}): Promise<PublicOnCallDevice> {
  const { ctx } = args;
  requireScope(ctx, "incidents:write");
  const grantId = requireGrantId(ctx);
  const userId = requireActorUserId(ctx);

  const parsed = registerDeviceInputSchema.parse(args.input);
  const now = new Date();

  return withTransaction(ctx, async (tx) => {
    await assertActorInWorkspace(tx, ctx);

    const existing = await tx
      .select()
      .from(oncallDevice)
      .where(eq(oncallDevice.installationId, parsed.installationId))
      .get();

    const values = {
      workspaceId: ctx.workspace.id,
      userId,
      grantId,
      expoPushToken:
        parsed.expoPushToken !== undefined
          ? parsed.expoPushToken
          : (existing?.expoPushToken ?? null),
      tokenInvalidatedAt:
        parsed.expoPushToken !== undefined
          ? null
          : (existing?.tokenInvalidatedAt ?? null),
      deviceConfiguration: parsed.configuration,
      lastReportedAt: now,
      updatedAt: now,
    };

    if (!existing) {
      const created = await tx
        .insert(oncallDevice)
        .values({ installationId: parsed.installationId, ...values })
        .returning()
        .get();
      if (!created) throw new Error("Failed to insert oncall device");
      await emitAudit(tx, ctx, {
        action: "oncall_device.create",
        entityType: "oncall_device",
        entityId: created.id,
        after: created,
      });
      return toPublicOnCallDevice(created);
    }

    const updated = await tx
      .update(oncallDevice)
      .set(values)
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
