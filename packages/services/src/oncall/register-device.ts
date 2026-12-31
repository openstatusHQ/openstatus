import { eq } from "@openstatus/db";
import { oauthGrant, oncallDevice } from "@openstatus/db/src/schema";

import { emitAudit } from "../audit";
import { requireScope } from "../auth";
import { type ServiceContext, withTransaction } from "../context";
import { ConflictError, ForbiddenError } from "../errors";
import { requireFeature } from "../features";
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
  requireFeature(ctx, "alerts");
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

    // An installation id alone is not proof of possession: only the
    // current owner (same user + workspace, possibly a fresh grant) may
    // rebind the row. Exception: once the prior grant is revoked, the
    // dead binding is released (deleted with audit) and the caller
    // registers fresh — this covers same-user workspace moves after
    // re-consent and a different user taking over a signed-out device.
    // A live prior grant keeps the row protected.
    let releasedExisting = existing;
    const ownsBinding =
      existing &&
      existing.userId === userId &&
      existing.workspaceId === ctx.workspace.id;
    if (existing && !ownsBinding) {
      const priorGrant = await tx
        .select({ revokedAt: oauthGrant.revokedAt })
        .from(oauthGrant)
        .where(eq(oauthGrant.id, existing.grantId))
        .get();
      if (!priorGrant?.revokedAt) {
        throw new ForbiddenError(
          "Installation is registered to another user or workspace; revoke the previous grant or unregister the device first",
        );
      }
      await tx
        .delete(oncallDevice)
        .where(eq(oncallDevice.id, existing.id))
        .run();
      await emitAudit(tx, ctx, {
        action: "oncall_device.delete",
        entityType: "oncall_device",
        entityId: existing.id,
        before: existing,
      });
      releasedExisting = undefined;
    }
    const existingRow = releasedExisting;

    // A push token held by another row cannot move here — unless that
    // row's grant is revoked: a signed-out device's binding is dead, and
    // a reinstall (same Expo token, fresh installation id) must be able
    // to claim it. Release the dead row exactly like the installation
    // id path above; a live grant keeps the conflict.
    if (parsed.expoPushToken) {
      const tokenHolder = await tx
        .select()
        .from(oncallDevice)
        .where(eq(oncallDevice.expoPushToken, parsed.expoPushToken))
        .get();
      if (tokenHolder && tokenHolder.id !== existingRow?.id) {
        const holderGrant = await tx
          .select({ revokedAt: oauthGrant.revokedAt })
          .from(oauthGrant)
          .where(eq(oauthGrant.id, tokenHolder.grantId))
          .get();
        if (!holderGrant?.revokedAt) {
          throw new ConflictError(
            "Expo push token is already registered to another device",
          );
        }
        await tx
          .delete(oncallDevice)
          .where(eq(oncallDevice.id, tokenHolder.id))
          .run();
        await emitAudit(tx, ctx, {
          action: "oncall_device.delete",
          entityType: "oncall_device",
          entityId: tokenHolder.id,
          before: tokenHolder,
        });
      }
    }

    const values = {
      workspaceId: ctx.workspace.id,
      userId,
      grantId,
      expoPushToken:
        parsed.expoPushToken !== undefined
          ? parsed.expoPushToken
          : (existingRow?.expoPushToken ?? null),
      // Resubmitting the same token is not a revalidation: keep the
      // invalidation until a different token arrives.
      tokenInvalidatedAt:
        parsed.expoPushToken === undefined ||
        parsed.expoPushToken === existingRow?.expoPushToken
          ? (existingRow?.tokenInvalidatedAt ?? null)
          : null,
      deviceConfiguration: parsed.configuration,
      lastReportedAt: now,
      updatedAt: now,
    };

    // The pre-check above covers the deterministic case; on a remote
    // database a concurrent register can still win the unique index before
    // this transaction commits. Answer a violation with the same conflict
    // instead of an unhandled 500.
    try {
      if (!existingRow) {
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
        .where(eq(oncallDevice.id, existingRow.id))
        .returning()
        .get();
      if (!updated) throw new Error("Failed to update oncall device");
      await emitAudit(tx, ctx, {
        action: "oncall_device.update",
        entityType: "oncall_device",
        entityId: updated.id,
        before: existingRow,
        after: updated,
      });
      return toPublicOnCallDevice(updated);
    } catch (error) {
      if (
        error instanceof Error &&
        error.message.includes(
          "UNIQUE constraint failed: oncall_device.expo_push_token",
        )
      ) {
        throw new ConflictError(
          "Expo push token is already registered to another device",
        );
      }
      if (
        error instanceof Error &&
        error.message.includes(
          "UNIQUE constraint failed: oncall_device.installation_id",
        )
      ) {
        throw new ConflictError("Installation is already registered");
      }
      throw error;
    }
  });
}
