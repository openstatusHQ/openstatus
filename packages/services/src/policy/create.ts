import { policy } from "@openstatus/db/src/schema";

import { emitAudit } from "../audit";
import { requireScope } from "../auth";
import {
  type ServiceContext,
  tryGetActorUserId,
  withTransaction,
} from "../context";
import { requireFeature } from "../features";
import { clearOtherDefaults, parseConfiguration } from "./internal";
import { CreatePolicyInput } from "./schemas";

export async function createPolicy(args: {
  ctx: ServiceContext;
  input: CreatePolicyInput;
}) {
  const { ctx } = args;
  requireScope(ctx, "pages:write");
  requireFeature(ctx, "sla-policy");
  const input = CreatePolicyInput.parse(args.input);
  const actorUserId = tryGetActorUserId(ctx.actor);

  return withTransaction(ctx, async (tx) => {
    const row = await tx
      .insert(policy)
      .values({
        workspaceId: ctx.workspace.id,
        name: input.name,
        type: input.type,
        isDefault: input.isDefault,
        target: input.target,
        configuration: parseConfiguration(input.type, input.configuration),
        createdBy: actorUserId,
        updatedBy: actorUserId,
      })
      .returning()
      .get();
    if (row.isDefault) {
      await clearOtherDefaults({ tx, ctx, type: row.type, exceptId: row.id });
    }
    await emitAudit(tx, ctx, {
      action: "policy.create",
      entityType: "policy",
      entityId: row.id,
      after: row,
    });
    return row;
  });
}
