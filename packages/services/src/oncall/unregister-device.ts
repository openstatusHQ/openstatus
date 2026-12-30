import { eq } from "@openstatus/db";
import { oncallDevice } from "@openstatus/db/src/schema";

import { emitAudit } from "../audit";
import { requireScope } from "../auth";
import { type ServiceContext, withTransaction } from "../context";
import { requireFeature } from "../features";
import {
  assertActorInWorkspace,
  getOwnDevice,
  requireGrantId,
} from "./internal";
import {
  type UnregisterDeviceInput,
  unregisterDeviceInputSchema,
} from "./schemas";

export async function unregisterDevice(args: {
  ctx: ServiceContext;
  input: UnregisterDeviceInput;
}): Promise<void> {
  const { ctx } = args;
  requireScope(ctx, "incidents:write");
  requireFeature(ctx, "alerts");
  requireGrantId(ctx);

  const parsed = unregisterDeviceInputSchema.parse(args.input);

  await withTransaction(ctx, async (tx) => {
    await assertActorInWorkspace(tx, ctx);
    const existing = await getOwnDevice(tx, ctx, parsed.installationId);

    await tx.delete(oncallDevice).where(eq(oncallDevice.id, existing.id)).run();

    await emitAudit(tx, ctx, {
      action: "oncall_device.delete",
      entityType: "oncall_device",
      entityId: existing.id,
      before: existing,
    });
  });
}
