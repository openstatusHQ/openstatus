import { eq } from "@openstatus/db";
import { policy } from "@openstatus/db/src/schema";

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
  getPolicyInWorkspace,
  parseConfiguration,
} from "./internal";
import { UpdatePolicyInput } from "./schemas";

export async function updatePolicy(args: {
  ctx: ServiceContext;
  input: UpdatePolicyInput;
}) {
  const { ctx } = args;
  requireScope(ctx, "pages:write");
  requireFeature(ctx, "sla-policy");
  const input = UpdatePolicyInput.parse(args.input);

  return withTransaction(ctx, async (tx) => {
    const existing = await getPolicyInWorkspace({
      tx,
      id: input.id,
      workspaceId: ctx.workspace.id,
    });
    const updated = await tx
      .update(policy)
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
      .where(eq(policy.id, existing.id))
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
      action: "policy.update",
      entityType: "policy",
      entityId: updated.id,
      before: existing,
      after: updated,
    });
    return updated;
  });
}
