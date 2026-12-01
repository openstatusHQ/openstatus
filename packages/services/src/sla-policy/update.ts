import { eq } from "@openstatus/db";
import { slaPolicy } from "@openstatus/db/src/schema";

import { emitAudit } from "../audit";
import { requireScope } from "../auth";
import {
  type ServiceContext,
  tryGetActorUserId,
  withTransaction,
} from "../context";
import { requireFeature } from "../features";
import {
  clearOtherDefaults,
  getSlaPolicyInWorkspace,
  parseConfiguration,
} from "./internal";
import { UpdateSlaPolicyInput } from "./schemas";

export async function updateSlaPolicy(args: {
  ctx: ServiceContext;
  input: UpdateSlaPolicyInput;
}) {
  const { ctx } = args;
  requireScope(ctx, "pages:write");
  requireFeature(ctx, "sla-policy");
  const input = UpdateSlaPolicyInput.parse(args.input);

  return withTransaction(ctx, async (tx) => {
    const existing = await getSlaPolicyInWorkspace({
      tx,
      id: input.id,
      workspaceId: ctx.workspace.id,
    });
    const updated = await tx
      .update(slaPolicy)
      .set({
        name: input.name ?? existing.name,
        target: input.target ?? existing.target,
        isDefault: input.isDefault ?? existing.isDefault,
        configuration:
          input.configuration !== undefined
            ? parseConfiguration(existing.type, input.configuration)
            : existing.configuration,
        updatedBy: tryGetActorUserId(ctx.actor),
        updatedAt: new Date(),
      })
      .where(eq(slaPolicy.id, existing.id))
      .returning()
      .get();
    if (updated.isDefault && !existing.isDefault) {
      await clearOtherDefaults({
        tx,
        ctx,
        type: updated.type,
        exceptId: updated.id,
      });
    }
    await emitAudit(tx, ctx, {
      action: "sla_policy.update",
      entityType: "sla_policy",
      entityId: updated.id,
      before: existing,
      after: updated,
    });
    return updated;
  });
}
