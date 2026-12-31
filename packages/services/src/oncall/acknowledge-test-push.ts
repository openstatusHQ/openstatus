import { eq } from "@openstatus/db";
import { oncallDevice } from "@openstatus/db/src/schema";

import { emitAudit } from "../audit";
import { requireScope } from "../auth";
import { type ServiceContext, withTransaction } from "../context";
import { ValidationError } from "../errors";
import { requireFeature } from "../features";
import {
  assertActorInWorkspace,
  getOwnDevice,
  requireGrantId,
} from "./internal";
import { type PublicOnCallDevice, toPublicOnCallDevice } from "./public-device";
import {
  type AcknowledgeTestPushInput,
  acknowledgeTestPushInputSchema,
} from "./schemas";

export async function acknowledgeTestPush(args: {
  ctx: ServiceContext;
  input: AcknowledgeTestPushInput;
}): Promise<PublicOnCallDevice> {
  const { ctx } = args;
  requireScope(ctx, "incidents:write");
  requireFeature(ctx, "alerts");
  requireGrantId(ctx);

  const parsed = acknowledgeTestPushInputSchema.parse(args.input);
  const now = new Date();

  return withTransaction(ctx, async (tx) => {
    await assertActorInWorkspace(tx, ctx);
    const existing = await getOwnDevice(tx, ctx, parsed.installationId);
    // Accept the plain nonce or its in-flight stored forms: the legacy
    // `pending:<nonce>` marker and the stamped `pending:<nonce>@<ms>` —
    // an ack can land while the send HTTP call has not returned yet.
    if (
      !existing.testNonce ||
      (existing.testNonce !== parsed.testNonce &&
        existing.testNonce !== `pending:${parsed.testNonce}` &&
        !existing.testNonce.startsWith(`pending:${parsed.testNonce}@`))
    ) {
      throw new ValidationError("Test push nonce does not match");
    }

    const updated = await tx
      .update(oncallDevice)
      .set({ testAckedAt: now, updatedAt: now })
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
